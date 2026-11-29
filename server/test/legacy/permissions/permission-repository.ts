import { PoolClient } from "pg";
import {
  DEFAULT_ROLE_GRANTS,
  PermissionKey,
} from "../../../src/domain/permissions/catalog";

/** All functions require an existing authenticated tenant transaction. */
export async function hasPermission(
  client: PoolClient,
  key: PermissionKey,
  locationId?: string,
): Promise<boolean> {
  const result = await client.query(
    "SELECT tenant_has_permission($1,$2::bigint) AS allowed",
    [key, locationId ?? null],
  );
  return result.rows[0]?.allowed === true;
}

/** Provisioning must create the first active admin membership in the same transaction. */
export async function seedDefaultRoles(
  client: PoolClient,
  tenantId: string,
  actorId: string,
  now: Date,
): Promise<void> {
  for (const [name, keys] of Object.entries(DEFAULT_ROLE_GRANTS)) {
    const result = await client.query(
      "INSERT INTO tenant_role(tenant_id,name,protected_admin,status,created_at,created_by) VALUES ($1,$2,$3,'active',$4,$5) RETURNING id",
      [tenantId, name, name === "Tenant Admin", now, actorId],
    );
    for (const key of keys)
      await client.query(
        "INSERT INTO role_permission(tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,$4,$5)",
        [tenantId, result.rows[0].id, key, now, actorId],
      );
  }
}

type GrantKind = "membershipRole" | "membershipLocation" | "rolePermission";
const grantTables = {
  membershipRole: {
    table: "membership_role",
    left: "membership_id",
    right: "role_id",
    permission: "user.manage",
  },
  membershipLocation: {
    table: "membership_location",
    left: "membership_id",
    right: "location_id",
    permission: "user.manage",
  },
  rolePermission: {
    table: "role_permission",
    left: "role_id",
    right: "permission_key",
    permission: "role.manage",
  },
} as const;

/** Mutates a stable grant tuple inside an authenticated write transaction. */
export async function setGrant(
  client: PoolClient,
  kind: GrantKind,
  left: string,
  right: string,
  granted: boolean,
): Promise<string> {
  const spec = grantTables[kind];
  const ctx = (
    await client.query(`SELECT NULLIF(current_setting('app.tenant_id',true),'') AS tenant,
    NULLIF(current_setting('app.actor_id',true),'') AS actor,
    NULLIF(current_setting('app.event_time',true),'') AS event_time`)
  ).rows[0];
  if (!ctx?.tenant || !ctx.actor || !ctx.event_time)
    throw new Error("Write context required");
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('go-electric-admin:' || $1::text,0))",
    [ctx.tenant],
  );
  if (!(await hasPermission(client, spec.permission)))
    throw new Error("Permission denied");
  const existing = (
    await client.query(
      `SELECT id,deleted_at FROM ${spec.table} WHERE tenant_id=$1 AND ${spec.left}=$2 AND ${spec.right}=$3 FOR UPDATE`,
      [ctx.tenant, left, right],
    )
  ).rows[0];
  if (!granted && !existing) throw new Error("Grant not found");
  if (
    existing &&
    ((granted && existing.deleted_at === null) ||
      (!granted && existing.deleted_at !== null))
  )
    return existing.id as string;
  const action = granted
    ? existing
      ? "grant.regrant"
      : "grant.assign"
    : "grant.revoke";
  const previous =
    (await client.query("SELECT current_setting('app.action',true) AS action"))
      .rows[0]?.action ?? "";
  await client.query("SELECT set_config('app.action',$1,true)", [action]);
  let result;
  if (granted) {
    result = await client.query(
      `INSERT INTO ${spec.table}(tenant_id,${spec.left},${spec.right},created_at,created_by)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tenant_id,${spec.left},${spec.right}) DO UPDATE
      SET deleted_at=NULL,deleted_by=NULL,updated_at=$4,updated_by=$5,version=${spec.table}.version+1
      WHERE ${spec.table}.deleted_at IS NOT NULL RETURNING id`,
      [ctx.tenant, left, right, ctx.event_time, ctx.actor],
    );
  } else {
    result = await client.query(
      `UPDATE ${spec.table} SET deleted_at=$4,deleted_by=$5,updated_at=$4,updated_by=$5,version=version+1
      WHERE tenant_id=$1 AND ${spec.left}=$2 AND ${spec.right}=$3 AND deleted_at IS NULL RETURNING id`,
      [ctx.tenant, left, right, ctx.event_time, ctx.actor],
    );
  }
  await client.query("SELECT set_config('app.action',$1,true)", [previous]);
  if (!result.rows[0]) throw new Error("Grant changed concurrently");
  return result.rows[0].id as string;
}
