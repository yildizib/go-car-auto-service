import { Pool } from "pg";
import {
  PlatformAuthorizer,
  PlatformTenantInspector,
  PlatformTenantMetadata,
} from "../../ports/platform-transaction";

// This capability deliberately exposes a fixed metadata query only; it is not
// registered with HTTP and does not authorize tenant support access.
export class PostgresPlatformTenantInspector implements PlatformTenantInspector {
  constructor(
    private readonly pool: Pool,
    private readonly authorizer: PlatformAuthorizer,
  ) {}
  async inspectTenant(
    tenantId: string,
    authorization: unknown,
  ): Promise<PlatformTenantMetadata | null> {
    if (
      !/^[1-9][0-9]*$/.test(tenantId) ||
      !(await this.authorizer.authorize(
        "global_admin.tenant.inspect",
        authorization,
      ))
    )
      throw new Error("Platform authorization required");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN READ ONLY");
      const role =
        await client.query(`SELECT r.rolsuper OR r.rolbypassrls OR EXISTS
        (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
         WHERE n.nspname=current_schema() AND c.relname='audit_event' AND pg_has_role(current_user,c.relowner,'USAGE')) AS privileged
        FROM pg_roles r WHERE r.rolname=current_user`);
      if (!role.rows[0]?.privileged)
        throw new Error("Separate privileged platform role required");
      const result = await client.query(
        "SELECT id, name, status, default_locale FROM tenant WHERE id=$1",
        [tenantId],
      );
      await client.query("COMMIT");
      const row = result.rows[0];
      return row
        ? {
            id: row.id,
            name: row.name,
            status: row.status,
            defaultLocale: row.default_locale,
          }
        : null;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release(true);
    }
  }
}
