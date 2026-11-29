import { EntityManager } from "typeorm";
import {
  assertVerifiedManager,
  withOrmTenantTransactionOutcome,
} from "../orm/tenant-scope";
import { ScopedDataSource } from "../orm/runtime-sources";
import { TenantContext } from "../../../ports/tenant-context";
import { keyPattern, lockSql } from "./media-lock";

export async function mediaWriteAuthorization(
  manager: EntityManager,
  tenant: string,
  location: string,
): Promise<{ actor: string; time: Date }> {
  assertVerifiedManager(manager);
  const [context] = await manager.query(
    "SELECT current_setting('app.tenant_id',true) AS tenant,current_setting('app.location_id',true) AS location,current_setting('app.actor_id',true) AS actor,current_setting('app.event_time',true) AS time",
  );
  if (
    !context?.tenant ||
    context.tenant !== tenant ||
    !context.location ||
    context.location !== location ||
    !context.actor ||
    !context.time
  )
    throw new Error("Invalid media write context");
  await manager.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('go-electric-admin:' || $1::text,0))",
    [tenant],
  );
  const [allowed] = await manager.query(
    "SELECT tenant_has_permission($1,$2::bigint) AS allowed",
    ["media.add", location],
  );
  if (!allowed?.allowed) throw new Error("Media access denied");
  return { actor: context.actor, time: new Date(context.time) };
}
export async function lockMediaKey(
  manager: EntityManager,
  key: string,
): Promise<void> {
  assertVerifiedManager(manager);
  if (!keyPattern.test(key)) throw new Error("Invalid media key");
  await manager.query(lockSql, [key]);
}
export async function mediaLocationStillAssigned(
  manager: EntityManager,
): Promise<boolean> {
  assertVerifiedManager(manager);
  const [row] = await manager.query(
    "SELECT tenant_context_location() AS allowed",
  );
  return row?.allowed === true;
}
export async function withMediaTenantTransaction<T>(
  source: ScopedDataSource<"tenant">,
  context: TenantContext,
  work: (manager: EntityManager) => Promise<T>,
): Promise<
  | { outcome: "committed"; value: T }
  | { outcome: "rolledBack" }
  | { outcome: "unknown" }
> {
  const result = await withOrmTenantTransactionOutcome(source, context, work);
  return result.outcome === "committed" ? result : { outcome: result.outcome };
}
