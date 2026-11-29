import { Pool, PoolClient } from "pg";
import {
  StaffAuthStore,
  StaffAuthTransaction,
  StaffSession,
  StaffUser,
} from "../../../src/ports/staff-auth/store";

function user(row: Record<string, unknown>): StaffUser {
  return {
    id: row.user_id as string,
    actorId: row.actor_id as string,
    loginName: row.login_name as string,
    passwordHash: row.password_hash as string,
    status: row.status as string,
    mustChangePassword: row.must_change_password as boolean,
    tempPasswordExpiresAt: row.temp_password_expires_at as Date | null,
  };
}
class PgStaffAuthTransaction implements StaffAuthTransaction {
  constructor(private readonly c: PoolClient) {}
  private async hasActiveMembership(userId: string): Promise<boolean> {
    const result = await this.c.query(
      "SELECT staff_has_active_membership($1::bigint) AS allowed",
      [userId],
    );
    return result.rows[0]?.allowed === true;
  }
  async userByLogin(login: string): Promise<StaffUser | null> {
    const result = await this.c.query(
      `SELECT u.id AS user_id,a.id AS actor_id,u.login_name,u.password_hash,u.status,u.must_change_password,u.temp_password_expires_at
      FROM app_user u JOIN actor a ON a.app_user_id=u.id AND a.kind='tenant_user'
      WHERE u.login_name=$1 AND staff_has_active_membership(u.id) FOR UPDATE OF u`,
      [login],
    );
    return result.rowCount &&
      (await this.hasActiveMembership(result.rows[0].user_id))
      ? user(result.rows[0])
      : null;
  }
  async sessionByHash(
    kind: "access" | "refresh",
    hash: string,
  ): Promise<StaffSession | null> {
    const column =
      kind === "access" ? "access_token_hash" : "refresh_token_hash";
    const result = await this.c.query(
      `SELECT s.id AS session_id,s.expires_at,s.access_expires_at,s.revoked_at,u.id AS user_id,a.id AS actor_id,u.login_name,u.password_hash,u.status,u.must_change_password,u.temp_password_expires_at
      FROM auth_session s JOIN app_user u ON u.id=s.user_id JOIN actor a ON a.app_user_id=u.id AND a.kind='tenant_user'
      WHERE s.${column}=$1 AND staff_has_active_membership(u.id) FOR UPDATE OF s,u`,
      [hash],
    );
    if (
      !result.rowCount ||
      !(await this.hasActiveMembership(result.rows[0].user_id))
    )
      return null;
    const row = result.rows[0];
    return {
      id: row.session_id,
      user: user(row),
      expiresAt: row.expires_at,
      accessExpiresAt: row.access_expires_at,
      revokedAt: row.revoked_at,
    };
  }
  async context(
    actorId: string,
    requestId: string,
    action: string,
    instant: Date,
  ): Promise<void> {
    await this.c.query(
      "SELECT set_config('app.tenant_id','',true),set_config('app.actor_id',$1,true),set_config('app.request_id',$2,true),set_config('app.action',$3,true),set_config('app.event_time',$4,true),set_config('app.reason','',true)",
      [actorId, requestId, action, instant.toISOString()],
    );
  }
  async recordAuthentication(
    actorId: string,
    requestId: string,
  ): Promise<void> {
    await this.c.query(
      "SELECT record_authentication_event($1,NULL,'auth.success',$2)",
      [actorId, requestId],
    );
  }
  async createSession(
    userId: string,
    accessHash: string,
    refreshHash: string,
    accessExpiresAt: Date,
    expiresAt: Date,
    actor: string,
    at: Date,
  ): Promise<void> {
    await this.c.query(
      "INSERT INTO auth_session (user_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [userId, refreshHash, accessHash, accessExpiresAt, expiresAt, at, actor],
    );
  }
  async rotateSession(
    sessionId: string,
    accessHash: string,
    refreshHash: string,
    accessExpiresAt: Date,
    actor: string,
    at: Date,
  ): Promise<void> {
    await this.c.query(
      "UPDATE auth_session SET access_token_hash=$1,refresh_token_hash=$2,access_expires_at=$3,updated_at=$4,updated_by=$5,version=version+1 WHERE id=$6",
      [accessHash, refreshHash, accessExpiresAt, at, actor, sessionId],
    );
  }
  async changePassword(
    userId: string,
    hash: string,
    actor: string,
    at: Date,
  ): Promise<void> {
    await this.c.query(
      "UPDATE app_user SET password_hash=$1,must_change_password=false,temp_password_expires_at=NULL,updated_at=$2,updated_by=$3,version=version+1 WHERE id=$4",
      [hash, at, actor, userId],
    );
  }
  async revokeOtherSessions(
    userId: string,
    exceptSessionId: string,
    actor: string,
    at: Date,
  ): Promise<void> {
    await this.c.query(
      "UPDATE auth_session SET revoked_at=$1,updated_at=$1,updated_by=$2,version=version+1 WHERE user_id=$3 AND id<>$4 AND revoked_at IS NULL",
      [at, actor, userId, exceptSessionId],
    );
  }
  async revokeSession(
    sessionId: string,
    actor: string,
    at: Date,
  ): Promise<void> {
    await this.c.query(
      "UPDATE auth_session SET revoked_at=$1,updated_at=$1,updated_by=$2,version=version+1 WHERE id=$3",
      [at, actor, sessionId],
    );
  }
}
export class PgStaffAuthStore implements StaffAuthStore {
  constructor(private readonly pool: Pool) {}
  async transaction<T>(
    work: (tx: StaffAuthTransaction) => Promise<T>,
  ): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      const value = await work(new PgStaffAuthTransaction(c));
      await c.query("COMMIT");
      return value;
    } catch (error) {
      await c.query("ROLLBACK");
      throw error;
    } finally {
      c.release(true);
    }
  }
}
