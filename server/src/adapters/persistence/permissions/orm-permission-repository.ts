import { EntityManager, EntityTarget, ObjectLiteral } from "typeorm";
import { PermissionKey } from "../../../domain/permissions/catalog";
import { RolePermissionEntity } from "../orm/role-permission.entity";
import { MembershipRoleEntity } from "../orm/membership-role.entity";
import { MembershipLocationEntity } from "../orm/membership-location.entity";
import { getVerifiedRepository } from "../orm/tenant-scope";
import {
  lockTenantAdministration,
  permissionAllowed,
  permissionWriteContext,
  setPermissionAction,
} from "./orm-permission-security";

export const hasOrmPermission = permissionAllowed;
export const lockOrmTenantAdministration = lockTenantAdministration;
export const ormPermissionWriteContext = permissionWriteContext;
type GrantKind = "membershipRole" | "membershipLocation" | "rolePermission";
const grants: Record<
  GrantKind,
  {
    entity: EntityTarget<ObjectLiteral>;
    left: string;
    right: string;
    permission: PermissionKey;
  }
> = {
  membershipRole: {
    entity: MembershipRoleEntity,
    left: "membershipId",
    right: "roleId",
    permission: "user.manage",
  },
  membershipLocation: {
    entity: MembershipLocationEntity,
    left: "membershipId",
    right: "locationId",
    permission: "user.manage",
  },
  rolePermission: {
    entity: RolePermissionEntity,
    left: "roleId",
    right: "permissionKey",
    permission: "role.manage",
  },
};
export async function setOrmGrant(
  manager: EntityManager,
  kind: GrantKind,
  left: string,
  right: string,
  granted: boolean,
): Promise<string> {
  const spec = grants[kind];
  if (!spec) throw new Error("Invalid grant kind");
  const ctx = await permissionWriteContext(manager);
  await lockTenantAdministration(manager, ctx.tenant);
  if (!(await permissionAllowed(manager, spec.permission)))
    throw new Error("Permission denied");
  const existing = await getVerifiedRepository(manager, spec.entity)
    .createQueryBuilder("g")
    .where("g.tenantId = :tenant", { tenant: ctx.tenant })
    .andWhere(`g.${spec.left} = :left`, { left })
    .andWhere(`g.${spec.right} = :right`, { right })
    .setLock("pessimistic_write")
    .getOne();
  if (!granted && !existing) throw new Error("Grant not found");
  if (
    existing &&
    ((granted && existing.deletedAt === null) ||
      (!granted && existing.deletedAt !== null))
  )
    return existing.id as string;
  await setPermissionAction(
    manager,
    granted ? (existing ? "grant.regrant" : "grant.assign") : "grant.revoke",
  );
  try {
    if (!existing) {
      const result = await getVerifiedRepository(manager, spec.entity)
        .createQueryBuilder()
        .insert()
        .values({
          tenantId: ctx.tenant,
          [spec.left]: left,
          [spec.right]: right,
          createdAt: ctx.eventTime,
          createdBy: ctx.actor,
        })
        .returning(["id"])
        .execute();
      if (!result.raw[0]?.id) throw new Error("Grant changed concurrently");
      return result.raw[0].id as string;
    }
    const result = await getVerifiedRepository(manager, spec.entity)
      .createQueryBuilder()
      .update()
      .set({
        deletedAt: granted ? null : ctx.eventTime,
        deletedBy: granted ? null : ctx.actor,
        updatedAt: ctx.eventTime,
        updatedBy: ctx.actor,
        version: () => '"version" + 1',
      })
      .where("id = :id AND tenant_id = :tenant", {
        id: existing.id,
        tenant: ctx.tenant,
      })
      .execute();
    if (result.affected !== 1) throw new Error("Grant changed concurrently");
    return existing.id as string;
  } finally {
    await setPermissionAction(manager, ctx.action);
  }
}
