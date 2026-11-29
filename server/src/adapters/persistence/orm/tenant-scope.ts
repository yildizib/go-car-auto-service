import {
  EntityManager,
  EntityTarget,
  ObjectLiteral,
  QueryRunner,
  Repository,
} from "typeorm";
import { TenantContext } from "../../../ports/tenant-context";
import { ScopedDataSource } from "./runtime-sources";

import { isSourcePoisoned, poisonSource } from "./source-health";
const verified = new WeakMap<EntityManager, object>();

export function assertVerifiedManager(manager: EntityManager): void {
  const source = verified.get(manager);
  if (
    !source ||
    isSourcePoisoned(source) ||
    !manager.queryRunner?.isTransactionActive
  )
    throw new Error("An active scoped transaction is required");
}

export async function assertStaffSession(
  manager: EntityManager,
  hash: string,
): Promise<void> {
  assertVerifiedManager(manager);
  await manager.query("SELECT tenant_assert_staff_session($1)", [hash]);
}

export async function staffReadAllowed(
  manager: EntityManager,
  hash: string,
  locationId: string,
): Promise<boolean> {
  assertVerifiedManager(manager);
  const [result] = await manager.query(
    "SELECT tenant_staff_read_allowed($1,$2) AS allowed",
    [hash, locationId],
  );
  return result?.allowed === true;
}

export async function createTenantUserIdentity(
  manager: EntityManager,
  login: string,
  hash: string,
  expiry: Date,
  name: string,
): Promise<string> {
  assertVerifiedManager(manager);
  const [row] = await manager.query(
    "SELECT tenant_create_user($1,$2,$3,$4) AS id",
    [login, hash, expiry, name],
  );
  return row.id as string;
}

export async function resetTenantUserIdentity(
  manager: EntityManager,
  id: string,
  hash: string,
  expiry: Date,
): Promise<boolean> {
  assertVerifiedManager(manager);
  const [row] = await manager.query(
    "SELECT tenant_reset_user_password($1,$2,$3) AS allowed",
    [id, hash, expiry],
  );
  return row?.allowed === true;
}

export type TenantSettingsRow = {
  id: string;
  name: string;
  default_locale: string;
  status: string;
  version: string;
};

export async function readTenantSettings(
  manager: EntityManager,
): Promise<TenantSettingsRow | undefined> {
  assertVerifiedManager(manager);
  const [row] = (await manager.query(
    "SELECT * FROM tenant_settings_read()",
  )) as TenantSettingsRow[];
  return row;
}

export async function updateTenantSettings(
  manager: EntityManager,
  version: string,
  name: string,
  locale: string,
): Promise<TenantSettingsRow | undefined> {
  assertVerifiedManager(manager);
  const [row] = (await manager.query(
    "SELECT * FROM tenant_settings_update($1,$2,$3)",
    [version, name, locale],
  )) as TenantSettingsRow[];
  return row;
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
  source: object,
  work: () => Promise<T>,
): Promise<T> {
  verified.set(manager, source);
  try {
    return await work();
  } finally {
    verified.delete(manager);
  }
}

// The outcome API is needed by file-backed writes: only a confirmed rollback
// permits deletion. A lost commit response or unhealthy pool is ambiguous.
export type TenantTransactionOutcome<T> =
  | { outcome: "committed"; value: T }
  | { outcome: "rolledBack" | "unknown"; error: unknown };

export async function withOrmTenantTransaction<T>(
  source: ScopedDataSource<"tenant">,
  context: TenantContext,
  work: (manager: EntityManager) => Promise<T>,
): Promise<T> {
  const result = await withOrmTenantTransactionOutcome(source, context, work);
  if (result.outcome !== "committed") throw result.error;
  return result.value;
}

export async function withOrmTenantTransactionOutcome<T>(
  source: ScopedDataSource<"tenant">,
  context: TenantContext,
  work: (manager: EntityManager) => Promise<T>,
): Promise<TenantTransactionOutcome<T>> {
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
    return { outcome: "unknown", error: new Error("Invalid tenant context") };
  if (isSourcePoisoned(source.dataSource))
    return {
      outcome: "unknown",
      error: new Error("Tenant data source is unavailable"),
    };
  let runner: QueryRunner;
  try {
    runner = source.dataSource.createQueryRunner();
  } catch (error) {
    return { outcome: "unknown", error };
  }
  let value!: T;
  let error: unknown = new Error("Tenant transaction unavailable");
  let outcome: "committed" | "rolledBack" | "unknown" = "unknown";
  let committing = false;
  try {
    await runner.connect();
    if (isSourcePoisoned(source.dataSource))
      throw new Error("Tenant data source is unavailable");
    await runner.query("DISCARD ALL");
    await runner.startTransaction("READ COMMITTED");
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
    if (!member?.allowed) throw new Error("Tenant membership required");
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
      if (!assigned?.allowed) throw new Error("Location assignment required");
    }
    if (isSourcePoisoned(source.dataSource))
      throw new Error("Tenant data source is unavailable");
    value = await useVerifiedManager(runner.manager, source.dataSource, () =>
      work(runner.manager),
    );
    if (isSourcePoisoned(source.dataSource))
      throw new Error("Tenant data source is unavailable");
    committing = true;
    await runner.commitTransaction();
    outcome = "committed";
  } catch (cause) {
    error = cause;
    try {
      if (runner.isTransactionActive) {
        await runner.rollbackTransaction();
        if (!committing) outcome = "rolledBack";
      }
    } catch {
      poisonSource(source.dataSource);
      outcome = "unknown";
    }
  }
  try {
    await runner.query("DISCARD ALL");
  } catch (cause) {
    poisonSource(source.dataSource);
    error = cause;
    outcome = "unknown";
  }
  try {
    await runner.release();
  } catch (cause) {
    poisonSource(source.dataSource);
    error = cause;
    outcome = "unknown";
  }
  if (isSourcePoisoned(source.dataSource)) {
    try {
      await source.dataSource.destroy();
    } catch {
      /* remains poisoned */
    }
  }
  return outcome === "committed" ? { outcome, value } : { outcome, error };
}
