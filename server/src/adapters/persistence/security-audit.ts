import { Pool } from "pg";
import {
  AuditedTenantSummary,
  SecurityAuditAuthorizer,
} from "../../ports/security-audit";

// Internal fixed operations only; no HTTP wiring. The authorizer must bind the
// supplied actor to an authenticated platform principal or authentication flow.
export class SecurityAudit {
  constructor(
    private readonly pool: Pool,
    private readonly authorizer: SecurityAuditAuthorizer,
  ) {}
  async recordAuthentication(
    action: "auth.success" | "auth.failure",
    requestId: string,
    authorization: unknown,
  ): Promise<void> {
    const identity = await this.authorizer.resolveAuthentication({
      action,
      authorization,
    });
    if (
      !identity ||
      !/^[1-9][0-9]*$/.test(identity.actorId) ||
      (identity.tenantId !== null && !/^[1-9][0-9]*$/.test(identity.tenantId))
    )
      throw new Error("Security audit authorization required");
    const { actorId, tenantId } = identity;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const row = await client.query(
        `SELECT a.id, a.kind, COALESCE(m.display_name,u.login_name,p.login_name,a.system_key) AS actor_name, m.id AS membership_id FROM actor a
        LEFT JOIN app_user u ON u.id=a.app_user_id LEFT JOIN platform_admin p ON p.id=a.platform_admin_id
        LEFT JOIN tenant_membership m ON m.user_id=a.app_user_id AND m.tenant_id=$2 WHERE a.id=$1`,
        [actorId, tenantId],
      );
      if (!row.rowCount) throw new Error("Unknown actor");
      const identityRow = row.rows[0];
      if (
        (identityRow.kind === "tenant_user" &&
          tenantId !== null &&
          !identityRow.membership_id) ||
        (identityRow.kind === "platform_admin" && tenantId !== null) ||
        (identityRow.kind === "system" && action !== "auth.failure")
      )
        throw new Error("Authentication audit scope mismatch");
      await client.query(
        "INSERT INTO audit_event (action,subject_type,subject_id,actor_name_snapshot,request_id,created_at,created_by,tenant_id) VALUES ($1,'actor',$2,$3,$4,$5,$2,$6)",
        [
          action,
          actorId,
          row.rows[0].actor_name,
          requestId,
          new Date().toISOString(),
          tenantId,
        ],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release(true);
    }
  }
  async readSupportTenant(
    sessionId: string,
    actorId: string,
    requestId: string,
    authorization: unknown,
  ): Promise<AuditedTenantSummary> {
    if (
      !/^[1-9][0-9]*$/.test(sessionId) ||
      !/^[1-9][0-9]*$/.test(actorId) ||
      !(await this.authorizer.authorizeSupport({
        action: "support.read",
        actorId,
        sessionId,
        authorization,
      }))
    )
      throw new Error("Support authorization required");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `SELECT t.id,t.name,t.status,t.default_locale,s.reason,p.login_name FROM support_session s
        JOIN platform_admin p ON p.id=s.platform_admin_id JOIN actor a ON a.platform_admin_id=p.id
        JOIN tenant t ON t.id=s.tenant_id WHERE s.id=$1 AND a.id=$2 AND p.status='active'
          AND s.ended_at IS NULL FOR SHARE OF s`,
        [sessionId, actorId],
      );
      if (!result.rowCount) throw new Error("Support session unavailable");
      const expiry = await client.query(
        "SELECT expires_at > clock_timestamp() AS active FROM support_session WHERE id=$1",
        [sessionId],
      );
      if (!expiry.rows[0]?.active)
        throw new Error("Support session unavailable");
      const r = result.rows[0];
      await client.query(
        "INSERT INTO audit_event (tenant_id,support_session_id,action,subject_type,subject_id,reason,actor_name_snapshot,request_id,created_at,created_by) VALUES ($1,$2,'support.read','tenant',$1,$3,$4,$5,$6,$7)",
        [
          r.id,
          sessionId,
          r.reason,
          r.login_name,
          requestId,
          new Date().toISOString(),
          actorId,
        ],
      );
      await client.query("COMMIT");
      return {
        id: r.id,
        name: r.name,
        status: r.status,
        defaultLocale: r.default_locale,
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release(true);
    }
  }
}
