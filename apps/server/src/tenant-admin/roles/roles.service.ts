import { Injectable } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import {
  PERMISSION_KEYS,
  type CreateRoleRequest,
  type PermissionKey,
  type RoleView,
  type UpdateRoleRequest,
} from '@ge/contracts';
import { AuditWriter } from '../../audit/audit.writer.js';
import type { Actor } from '../../auth/staff/current-actor.js';
import { rolePermission, tenantRole } from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';
import { conflict, isUniqueViolation, notFound, unique, versionConflict } from '../common.js';

@Injectable()
export class RolesService {
  constructor(private readonly audit: AuditWriter) {}

  catalog(): { permissions: readonly PermissionKey[] } {
    return { permissions: PERMISSION_KEYS };
  }

  list(tx: Tx, actor: Actor): Promise<RoleView[]> {
    return this.views(tx, actor.tenantId);
  }

  async create(tx: Tx, actor: Actor, body: CreateRoleRequest): Promise<RoleView> {
    let id: string;
    try {
      const [row] = await tx
        .insert(tenantRole)
        .values({ tenantId: actor.tenantId, name: body.name })
        .returning({ id: tenantRole.id });
      id = row!.id;
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict('name_taken');
      throw error;
    }
    await this.setPermissions(tx, actor.tenantId, id, unique(body.permissions));
    const [view] = await this.views(tx, actor.tenantId, id);
    await this.audit.write(tx, {
      action: 'role.created',
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      subjectType: 'tenant_role',
      subjectId: id,
      after: view,
    });
    return view!;
  }

  async update(tx: Tx, actor: Actor, id: string, body: UpdateRoleRequest): Promise<RoleView> {
    const [before] = await this.views(tx, actor.tenantId, id);
    if (!before) throw notFound();

    if (before.protectedAdmin) {
      const requested = body.permissions === undefined ? null : new Set(body.permissions);
      const permissionsChanged =
        requested !== null &&
        (requested.size !== before.permissions.length ||
          before.permissions.some((key) => !requested.has(key)));
      const statusChanged = body.status !== undefined && body.status !== before.status;
      if (permissionsChanged || statusChanged) throw conflict('protected_role');
    }

    try {
      const [updated] = await tx
        .update(tenantRole)
        .set({
          ...(body.name === undefined ? {} : { name: body.name }),
          ...(body.status === undefined ? {} : { status: body.status }),
          updatedAt: new Date(),
          version: sql`${tenantRole.version} + 1`,
        })
        .where(
          and(
            eq(tenantRole.id, id),
            eq(tenantRole.tenantId, actor.tenantId),
            eq(tenantRole.version, body.version),
          ),
        )
        .returning({ id: tenantRole.id });
      if (!updated) throw versionConflict();
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict('name_taken');
      throw error;
    }
    if (body.permissions && !before.protectedAdmin) {
      await tx.delete(rolePermission).where(eq(rolePermission.roleId, id));
      await this.setPermissions(tx, actor.tenantId, id, unique(body.permissions));
    }

    const [after] = await this.views(tx, actor.tenantId, id);
    await this.audit.write(tx, {
      action: 'role.updated',
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      subjectType: 'tenant_role',
      subjectId: id,
      before,
      after,
    });
    return after!;
  }

  private async setPermissions(
    tx: Tx,
    tenantId: string,
    roleId: string,
    keys: PermissionKey[],
  ): Promise<void> {
    if (keys.length === 0) return;
    await tx
      .insert(rolePermission)
      .values(keys.map((permissionKey) => ({ tenantId, roleId, permissionKey })));
  }

  private async views(tx: Tx, tenantId: string, id?: string): Promise<RoleView[]> {
    const roles = await tx
      .select()
      .from(tenantRole)
      .where(and(eq(tenantRole.tenantId, tenantId), id ? eq(tenantRole.id, id) : undefined))
      .orderBy(asc(tenantRole.name), asc(tenantRole.id));
    const permissions = await tx
      .select({ roleId: rolePermission.roleId, key: rolePermission.permissionKey })
      .from(rolePermission)
      .where(eq(rolePermission.tenantId, tenantId));
    const byRole = new Map<string, PermissionKey[]>();
    for (const row of permissions) {
      byRole.set(row.roleId, [...(byRole.get(row.roleId) ?? []), row.key as PermissionKey]);
    }
    return roles.map((role) => ({
      id: role.id,
      name: role.name,
      protectedAdmin: role.protectedAdmin,
      status: role.status,
      permissions: (byRole.get(role.id) ?? []).sort(),
      version: role.version,
    }));
  }
}
