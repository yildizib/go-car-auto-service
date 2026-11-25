import {
  EntityManager,
  EntityTarget,
  ObjectLiteral,
  QueryRunner,
  Repository,
} from "typeorm";
import { TenantContext } from "../tenant-transaction";
import { ScopedDataSource } from "./runtime-sources";

const poisoned = new WeakSet<object>();
const verified = new WeakSet<EntityManager>();

export function assertVerifiedManager(manager: EntityManager): void {
  if (!verified.has(manager) || !manager.queryRunner?.isTransactionActive)
    throw new Error("An active scoped transaction is required");
}

export function getVerifiedRepository<T extends ObjectLiteral>(
  manager: EntityManager,
  target: EntityTarget<T>,
): Repository<T> {
  assertVerifiedManager(manager);
  return manager.getRepository(target);
}

async function useVerifiedManager<T>(
  manager: EntityManager,
  work: () => Promise<T>,
): Promise<T> {
  verified.add(manager);
  try {
    return await work();
  } finally {
    verified.delete(manager);
  }
}

// GUCs and role checks require PostgreSQL-specific SQL. All repository work
// uses the same checked-out runner and is valid only within the callback.
export async function withOrmTenantTransaction<T>(
  source: ScopedDataSource<"tenant">,
  context: TenantContext,
  work: (manager: EntityManager) => Promise<T>,
): Promise<T> {
  const id = /^[1-9][0-9]*$/;
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (
    source.role !== "tenant" ||
    !id.test(context.tenantId) ||
    !id.test(context.actorId) ||
    !uuid.test(context.requestId) ||
    (context.write &&
      (!id.test(context.write.locationId) || !context.write.action.trim()))
  )
    throw new Error("Invalid tenant context");
  if (poisoned.has(source.dataSource))
    throw new Error("Tenant data source is unavailable");
  const runner: QueryRunner = source.dataSource.createQueryRunner();
  let result!: T;
  let failure: unknown;
  let failed = false;
  try {
    await runner.connect();
    if (poisoned.has(source.dataSource))
      throw new Error("Tenant data source is unavailable");
    // Erase any pre-existing session context before transaction-local values.
    await runner.query("DISCARD ALL");
    await runner.startTransaction();
    if (!context.write) await runner.query("SET TRANSACTION READ ONLY");
    const [role] = await runner.query(`SELECT r.rolsuper, r.rolbypassrls,
      EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname=current_schema() AND c.relrowsecurity AND pg_has_role(current_user,c.relowner,'USAGE')) AS owns_tables
      FROM pg_roles r WHERE r.rolname=current_user`);
    if (!role || role.rolsuper || role.rolbypassrls || role.owns_tables)
      throw new Error("Unsafe tenant database role");
    await runner.query(
      "SELECT set_config('app.tenant_id',$1,true),set_config('app.actor_id',$2,true),set_config('app.request_id',$3,true)",
      [context.tenantId, context.actorId, context.requestId],
    );
    const [member] = await runner.query(
      "SELECT tenant_context_member() AS allowed",
    );
    if (!member.allowed) throw new Error("Tenant membership required");
    if (context.write) {
      await runner.query(
        "SELECT set_config('app.location_id',$1,true),set_config('app.action',$2,true),set_config('app.reason',$3,true),set_config('app.event_time',$4,true)",
        [
          context.write.locationId,
          context.write.action,
          context.write.reason ?? "",
          new Date().toISOString(),
        ],
      );
      const [assigned] = await runner.query(
        "SELECT tenant_context_location() AS allowed",
      );
      if (!assigned.allowed) throw new Error("Location assignment required");
    }
    result = await useVerifiedManager(runner.manager, () =>
      work(runner.manager),
    );
    await runner.commitTransaction();
  } catch (error) {
    failed = true;
    failure = error;
    try {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
    } catch {
      poisoned.add(source.dataSource);
    }
  }
  try {
    await runner.query("DISCARD ALL");
  } catch (error) {
    poisoned.add(source.dataSource);
    failed = true;
    failure = error;
  }
  if (poisoned.has(source.dataSource)) {
    // Other checkouts observe the poisoned flag before touching their connection.
    try {
      await runner.release();
    } catch {
      /* connection is unusable */
    }
    try {
      await source.dataSource.destroy();
    } catch {
      /* remain poisoned */
    }
  } else {
    try {
      await runner.release();
    } catch (error) {
      poisoned.add(source.dataSource);
      failed = true;
      failure = error;
      try {
        await source.dataSource.destroy();
      } catch {
        /* remain poisoned */
      }
    }
  }
  if (failed) throw failure;
  return result;
}
