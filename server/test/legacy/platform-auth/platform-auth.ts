import { Pool, PoolClient } from "pg";
import {
  PlatformOperation,
  PlatformTransaction,
  PlatformTransactionPort,
} from "../../../src/ports/platform-auth/platform-auth";
const requestFormat =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const queries: Record<PlatformOperation, string> = {
  lockAccount:
    "SELECT p.*,a.id AS actor_id FROM platform_admin p JOIN platform_auth_actor a ON a.platform_admin_id=p.id WHERE p.login_name=$1 FOR UPDATE OF p",
  recordPasswordFailure:
    "UPDATE platform_admin SET password_failures=$2,password_locked_until=$3,updated_at=$4,updated_by=$5,version=version+1 WHERE id=$1",
  clearPasswordFailures:
    "UPDATE platform_admin SET password_failures=0,password_locked_until=NULL,updated_at=$2,updated_by=$3,version=version+1 WHERE id=$1",
  createChallenge:
    "INSERT INTO platform_mfa_challenge(platform_admin_id,challenge_token_hash,expires_at,created_at,created_by) VALUES ($1,$2,$3,$4,$5)",
  lockChallenge: `SELECT ch.id AS challenge_id,ch.expires_at AS challenge_expires,ch.consumed_at,ch.failed_attempts,p.*,a.id AS actor_id
        FROM platform_mfa_challenge ch JOIN platform_admin p ON p.id=ch.platform_admin_id JOIN platform_auth_actor a ON a.platform_admin_id=p.id
        WHERE ch.challenge_token_hash=$1 AND ch.platform_admin_id=$2 FOR UPDATE OF ch`,
  recordChallengeFailure:
    "UPDATE platform_mfa_challenge SET failed_attempts=failed_attempts+1,updated_at=$2,updated_by=$3,version=version+1 WHERE id=$1",
  recordMfaFailure:
    "UPDATE platform_admin SET mfa_failures=$2,mfa_locked_until=$3,updated_at=$4,updated_by=$5,version=version+1 WHERE id=$1",
  acceptMfa:
    "UPDATE platform_admin SET mfa_failures=0,mfa_locked_until=NULL,mfa_last_step=$2,updated_at=$3,updated_by=$4,version=version+1 WHERE id=$1",
  consumeChallenge:
    "UPDATE platform_mfa_challenge SET consumed_at=$2,updated_at=$2,updated_by=$3,version=version+1 WHERE id=$1",
  createSession:
    "INSERT INTO platform_session(platform_admin_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)",
  lockRefreshSession: `SELECT s.id AS session_id,s.expires_at,s.revoked_at,p.status,p.id AS admin_id,a.id AS actor_id
        FROM platform_session s JOIN platform_admin p ON p.id=s.platform_admin_id JOIN platform_auth_actor a ON a.platform_admin_id=p.id
        WHERE s.refresh_token_hash=$1 AND s.platform_admin_id=$2 FOR UPDATE OF s`,
  rotateSession:
    "UPDATE platform_session SET access_token_hash=$2,refresh_token_hash=$3,access_expires_at=$4,updated_at=$5,updated_by=$6,version=version+1 WHERE id=$1",
  findAccessSession: `SELECT p.id,p.login_name,p.status,a.id AS actor_id,s.revoked_at,s.access_expires_at,s.expires_at FROM platform_session s
        JOIN platform_admin p ON p.id=s.platform_admin_id JOIN platform_auth_actor a ON a.platform_admin_id=p.id
        WHERE s.access_token_hash=$1 AND s.platform_admin_id=$2 FOR SHARE OF s`,
  lockAccessSession: `SELECT s.id,s.revoked_at,s.access_expires_at,s.expires_at,p.status,p.id AS admin_id,a.id AS actor_id FROM platform_session s JOIN platform_admin p ON p.id=s.platform_admin_id
        JOIN platform_auth_actor a ON a.platform_admin_id=p.id WHERE s.access_token_hash=$1 AND s.platform_admin_id=$2 FOR UPDATE OF s`,
  revokeSession:
    "UPDATE platform_session SET revoked_at=$2,updated_at=$2,updated_by=$3,version=version+1 WHERE id=$1",
};

/** Uses an independently configured, least-privilege platform-auth database role. */
export class PostgresPlatformAuth implements PlatformTransactionPort {
  constructor(
    private readonly pool: Pool,
    private readonly role: string,
    private readonly clock: () => Date = () => new Date(),
  ) {
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(role))
      throw new Error("Invalid platform auth configuration");
  }
  async run<T>(
    requestId: string,
    action: string,
    body: (
      client: PlatformTransaction,
      time: Date,
      system: string,
    ) => Promise<T>,
  ): Promise<T> {
    if (!requestFormat.test(requestId)) throw new Error("Invalid request ID");
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      const dbRole =
        await c.query(`SELECT current_user AS name, r.rolsuper, r.rolbypassrls,
        EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relname='audit_event' AND pg_has_role(current_user,c.relowner,'USAGE')) AS owner
        FROM pg_roles r WHERE r.rolname=current_user`);
      if (
        dbRole.rows[0]?.name !== this.role ||
        dbRole.rows[0]?.rolsuper ||
        dbRole.rows[0]?.rolbypassrls ||
        dbRole.rows[0]?.owner
      )
        throw new Error("Invalid platform auth role");
      const system = (
        await c.query(
          "SELECT id FROM platform_auth_actor WHERE kind='system' AND system_key='system'",
        )
      ).rows[0]?.id as string | undefined;
      if (!system) throw new Error("System actor unavailable");
      const time = this.clock();
      if (!Number.isFinite(time.getTime()))
        throw new Error("Invalid server clock");
      await c.query(
        "SELECT set_config('app.actor_id',$1,true),set_config('app.request_id',$2,true),set_config('app.event_time',$3,true),set_config('app.action',$4,true),set_config('app.tenant_id','',true)",
        [system, requestId, time.toISOString(), action],
      );
      const tx: PlatformTransaction = {
        query: async (operation, values) => {
          if (operation === "lockChallenge") {
            const candidate = await c.query(
              "SELECT platform_admin_id FROM platform_mfa_challenge WHERE challenge_token_hash=$1",
              [values[0]],
            );
            if (!candidate.rows[0]) return { rows: [] };
            const admin = await c.query(
              "SELECT id FROM platform_admin WHERE id=$1 FOR UPDATE",
              [candidate.rows[0].platform_admin_id],
            );
            if (!admin.rows[0]) return { rows: [] };
            return c.query(queries[operation], [values[0], admin.rows[0].id]);
          }
          if (
            operation === "lockRefreshSession" ||
            operation === "lockAccessSession" ||
            operation === "findAccessSession"
          ) {
            const column =
              operation === "lockRefreshSession"
                ? "refresh_token_hash"
                : "access_token_hash";
            const candidate = await c.query(
              `SELECT platform_admin_id FROM platform_session WHERE ${column}=$1`,
              [values[0]],
            );
            if (!candidate.rows[0]) return { rows: [] };
            const admin = await c.query(
              "SELECT id,status FROM platform_admin WHERE id=$1 FOR SHARE",
              [candidate.rows[0].platform_admin_id],
            );
            if (!admin.rows[0]) return { rows: [] };
            const result = await c.query(queries[operation], [
              values[0],
              admin.rows[0].id,
            ]);
            for (const row of result.rows) row.status = admin.rows[0].status;
            return result;
          }
          return c.query(queries[operation], [...values]);
        },
        freshTime: () => this.freshTime(c),
        setActor: (actor) => this.setActor(c, actor),
        event: (actor, action, id) => this.event(c, actor, action, id),
      };
      const result = await body(tx, time, system);
      await c.query("COMMIT");
      return result;
    } catch (error) {
      await c.query("ROLLBACK");
      throw error;
    } finally {
      c.release(true);
    }
  }
  private async freshTime(c: PoolClient): Promise<Date> {
    const time = this.clock();
    if (!Number.isFinite(time.getTime()))
      throw new Error("Invalid server clock");
    await c.query("SELECT set_config('app.event_time',$1,true)", [
      time.toISOString(),
    ]);
    return time;
  }
  private async setActor(c: PoolClient, actor: string): Promise<void> {
    await c.query("SELECT set_config('app.actor_id',$1,true)", [actor]);
  }
  private async event(
    c: PoolClient,
    actor: string,
    action: "auth.success" | "auth.failure",
    requestId: string,
  ): Promise<void> {
    await this.setActor(c, actor);
    await c.query(
      "SELECT record_platform_authentication_event($1::bigint,$2::text,$3::uuid)",
      [actor, action, requestId],
    );
  }
}
