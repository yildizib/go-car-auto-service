import { EntityManager } from "typeorm";
import { assertVerifiedManager } from "../orm/tenant-scope";
import { PermissionKey } from "../../../domain/permissions/catalog";

export async function permissionAllowed(
  manager: EntityManager,
  key: PermissionKey,
  locationId?: string,
): Promise<boolean> {
  assertVerifiedManager(manager);
  const [row] = await manager.query(
    "SELECT tenant_has_permission($1,$2::bigint) AS allowed",
    [key, locationId ?? null],
  );
  return row?.allowed === true;
}
export async function permissionWriteContext(
  manager: EntityManager,
): Promise<{ tenant: string; actor: string; eventTime: Date; action: string }> {
  assertVerifiedManager(manager);
  const [row] = await manager.query(
    `SELECT NULLIF(current_setting('app.tenant_id',true),'') AS tenant, NULLIF(current_setting('app.actor_id',true),'') AS actor, NULLIF(current_setting('app.event_time',true),'') AS event_time, current_setting('app.action',true) AS action`,
  );
  if (!row?.tenant || !row.actor || !row.event_time)
    throw new Error("Write context required");
  return {
    tenant: row.tenant,
    actor: row.actor,
    eventTime: new Date(row.event_time),
    action: row.action ?? "",
  };
}
export async function lockTenantAdministration(
  manager: EntityManager,
  tenant: string,
): Promise<void> {
  assertVerifiedManager(manager);
  if (!/^[1-9][0-9]*$/.test(tenant)) throw new Error("Invalid tenant");
  await manager.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('go-electric-admin:' || $1::text,0))",
    [tenant],
  );
}
export async function setPermissionAction(
  manager: EntityManager,
  action: string,
): Promise<void> {
  assertVerifiedManager(manager);
  await manager.query("SELECT set_config('app.action',$1,true)", [action]);
}

export async function setVisitTransferDestination(
  manager: EntityManager,
  locationId: string,
): Promise<void> {
  assertVerifiedManager(manager);
  const rows = await manager.query(
    "SELECT set_config('app.location_id', $1::bigint::text, true) WHERE current_setting('app.action', true) = 'visit.transfer' AND tenant_has_permission('visit.create', $1::bigint)",
    [locationId],
  );
  if (rows.length !== 1)
    throw new Error("Authorized transfer context required");
}
