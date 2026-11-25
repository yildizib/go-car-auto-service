import { Pool, PoolClient } from "pg";

export type TenantContext = {
  tenantId: string;
  actorId: string;
  requestId: string;
  write?: { action: string; reason?: string; locationId: string };
};

// The caller must obtain this context from authenticated server state, never a
// request body. No connection or transaction escapes the callback.
export async function withTenantTransaction<T>(
  pool: Pool,
  context: TenantContext,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const positiveId = /^[1-9][0-9]*$/;
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (
    !positiveId.test(context.tenantId) ||
    !positiveId.test(context.actorId) ||
    !uuid.test(context.requestId) ||
    (context.write &&
      (!positiveId.test(context.write.locationId) ||
        !context.write.action.trim()))
  )
    throw new Error("Invalid tenant context");
  const client = await pool.connect();
  try {
    await client.query(context.write ? "BEGIN" : "BEGIN READ ONLY");
    const role = await client.query(`SELECT r.rolsuper, r.rolbypassrls,
      EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname=current_schema() AND c.relrowsecurity AND pg_has_role(current_user,c.relowner,'USAGE')) AS owns_tables
      FROM pg_roles r WHERE r.rolname=current_user`);
    if (
      role.rows[0]?.rolsuper ||
      role.rows[0]?.rolbypassrls ||
      role.rows[0]?.owns_tables ||
      !role.rows[0]
    )
      throw new Error("Unsafe tenant database role");
    await client.query(
      "SELECT set_config('app.tenant_id',$1,true), set_config('app.actor_id',$2,true), set_config('app.request_id',$3,true)",
      [context.tenantId, context.actorId, context.requestId],
    );
    const membership = await client.query(
      "SELECT tenant_context_member() AS allowed",
    );
    if (!membership.rows[0]?.allowed)
      throw new Error("Tenant membership required");
    if (context.write) {
      await client.query("SELECT set_config('app.location_id',$1,true)", [
        context.write.locationId,
      ]);
      const assigned = await client.query(
        "SELECT tenant_context_location() AS allowed",
      );
      if (!assigned.rows[0]?.allowed)
        throw new Error("Location assignment required");
      await client.query(
        "SELECT set_config('app.action',$1,true), set_config('app.reason',$2,true), set_config('app.event_time',$3,true), set_config('app.location_id',$4,true)",
        [
          context.write.action,
          context.write.reason ?? "",
          new Date().toISOString(),
          context.write.locationId,
        ],
      );
    }
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release(true);
  }
}
