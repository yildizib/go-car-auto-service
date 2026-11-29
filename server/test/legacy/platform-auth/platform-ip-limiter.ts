// Legacy reference adapter for regression tests only.
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { Pool } from "pg";

/** Shared fixed-window limiter. Source is the direct socket peer, never forwarded headers. */
export class PlatformIpLimiter {
  constructor(
    private readonly pool: Pool,
    private readonly role: string,
    private readonly key: Buffer,
    private readonly clock: () => Date = () => new Date(),
  ) {
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(role) || key.length !== 32)
      throw new Error("Invalid platform limiter configuration");
  }
  async consume(address: string, requestId: string): Promise<boolean> {
    const normalized =
      address.startsWith("::ffff:") && isIP(address.slice(7)) === 4
        ? address.slice(7)
        : address;
    if (
      !isIP(normalized) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        requestId,
      )
    )
      throw new Error("Invalid limiter context");
    const fingerprint = createHmac("sha256", this.key)
      .update(normalized)
      .digest("hex");
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      const role = (
        await c.query(`SELECT current_user AS name,r.rolsuper,r.rolbypassrls,
        EXISTS (SELECT 1 FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname=current_schema() AND t.relname='audit_event' AND pg_has_role(current_user,t.relowner,'USAGE')) AS owner
        FROM pg_roles r WHERE r.rolname=current_user`)
      ).rows[0];
      if (
        role?.name !== this.role ||
        role.rolsuper ||
        role.rolbypassrls ||
        role.owner
      )
        throw new Error("Invalid platform limiter role");
      const actor = (
        await c.query(
          "SELECT id FROM platform_auth_actor WHERE kind='system' AND system_key='system'",
        )
      ).rows[0]?.id;
      if (!actor) throw new Error("System actor unavailable");
      const now = this.clock();
      if (!Number.isFinite(now.getTime()))
        throw new Error("Invalid server clock");
      await c.query(
        "SELECT set_config('app.actor_id',$1,true),set_config('app.request_id',$2,true),set_config('app.event_time',$3,true),set_config('app.action','platform.auth.rate_limit',true),set_config('app.tenant_id','',true)",
        [actor, requestId, now.toISOString()],
      );
      await c.query(
        `DELETE FROM platform_auth_rate_limit WHERE id IN (SELECT id FROM platform_auth_rate_limit WHERE window_started_at < $1::timestamptz - interval '2 minutes' ORDER BY window_started_at LIMIT 100 FOR UPDATE SKIP LOCKED)`,
        [now.toISOString()],
      );
      const result = await c.query(
        `INSERT INTO platform_auth_rate_limit(source_secret_hash,window_started_at,attempts,created_at,created_by)
        VALUES($1,$2,1,$2,$3) ON CONFLICT(source_secret_hash) DO UPDATE SET
        attempts=CASE WHEN platform_auth_rate_limit.window_started_at <= $2::timestamptz - interval '1 minute' THEN 1 ELSE LEAST(platform_auth_rate_limit.attempts+1,31) END,
        window_started_at=CASE WHEN platform_auth_rate_limit.window_started_at <= $2::timestamptz - interval '1 minute' THEN $2 ELSE platform_auth_rate_limit.window_started_at END,
        updated_at=$2,updated_by=$3,version=platform_auth_rate_limit.version+1
        WHERE platform_auth_rate_limit.attempts < 31 OR platform_auth_rate_limit.window_started_at <= $2::timestamptz - interval '1 minute'
        RETURNING attempts`,
        [fingerprint, now.toISOString(), actor],
      );
      await c.query("COMMIT");
      return result.rowCount === 1 && Number(result.rows[0].attempts) <= 30;
    } catch (error) {
      await c.query("ROLLBACK");
      throw error;
    } finally {
      c.release(true);
    }
  }
}
