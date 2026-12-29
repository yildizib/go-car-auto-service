import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type {
  CreateUserRequest,
  CreateUserResponse,
  ResetPasswordResponse,
  UpdateUserRequest,
  UserView,
} from '@ge/contracts';
import { AuditWriter } from '../../audit/audit.writer.js';
import { SessionRepository } from '../../auth/sessions/session.repository.js';
import type { Actor } from '../../auth/staff/current-actor.js';
import {
  appUser,
  auditEvent,
  location,
  membershipLocation,
  membershipRole,
  tenantMembership,
  tenantRole,
} from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';
import { hashPassword } from '../../security/passwords.js';
import { generateTempPassword, TEMP_PASSWORD_TTL_HOURS } from '../../security/temp-password.js';
import { AdminGuardService } from '../admin-guard.service.js';
import { conflict, isUniqueViolation, notFound, unique, versionConflict } from '../common.js';

@Injectable()
export class UsersService {
  constructor(
    private readonly audit: AuditWriter,
    private readonly sessions: SessionRepository,
    private readonly adminGuard: AdminGuardService,
  ) {}

  async list(tx: Tx, actor: Actor): Promise<UserView[]> {
    return this.views(tx, actor.tenantId);
  }

  async create(tx: Tx, actor: Actor, body: CreateUserRequest): Promise<CreateUserResponse> {
    const roleIds = unique(body.roleIds);
    const locationIds = unique(body.locationIds);
    await this.assertRoles(tx, actor.tenantId, roleIds);
    await this.assertLocations(tx, actor.tenantId, locationIds);

    const loginName = body.loginName;
    const [existing] = await tx
      .select({ id: appUser.id })
      .from(appUser)
      .where(sql`lower(${appUser.loginName}) = lower(${loginName})`);

    let userId: string;
    let temporaryPassword: string | null = null;
    if (existing) {
      const [member] = await tx
        .select({ id: tenantMembership.id })
        .from(tenantMembership)
        .where(
          and(
            eq(tenantMembership.tenantId, actor.tenantId),
            eq(tenantMembership.userId, existing.id),
          ),
        );
      if (member) throw conflict('login_taken');
      userId = existing.id;
    } else {
      temporaryPassword = generateTempPassword();
      try {
        const [row] = await tx
          .insert(appUser)
          .values({
            loginName,
            passwordHash: await hashPassword(temporaryPassword),
            mustChangePassword: true,
            tempPasswordExpiresAt: new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 3_600_000),
          })
          .returning({ id: appUser.id });
        userId = row!.id;
      } catch (error) {
        if (isUniqueViolation(error)) throw conflict('login_taken');
        throw error;
      }
    }

    const [membership] = await tx
      .insert(tenantMembership)
      .values({ tenantId: actor.tenantId, userId, displayName: body.displayName })
      .returning({ id: tenantMembership.id });
    const membershipId = membership!.id;
    await this.assign(tx, actor.tenantId, membershipId, roleIds, locationIds);

    const [user] = await this.views(tx, actor.tenantId, membershipId);
    await this.audit.write(tx, {
      action: 'user.created',
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      subjectType: 'tenant_membership',
      subjectId: membershipId,
      after: { ...user, attached: existing !== undefined },
    });
    return { user: user!, temporaryPassword };
  }

  async update(
    tx: Tx,
    actor: Actor,
    membershipId: string,
    body: UpdateUserRequest,
  ): Promise<UserView> {
    const [before] = await this.views(tx, actor.tenantId, membershipId);
    if (!before) throw notFound();
    const roleIds = body.roleIds ? unique(body.roleIds) : undefined;
    const locationIds = body.locationIds ? unique(body.locationIds) : undefined;
    if (roleIds) await this.assertRoles(tx, actor.tenantId, roleIds);
    if (locationIds) await this.assertLocations(tx, actor.tenantId, locationIds);

    const apply = async () => {
      const [updated] = await tx
        .update(tenantMembership)
        .set({
          ...(body.displayName === undefined ? {} : { displayName: body.displayName }),
          ...(body.status === undefined ? {} : { status: body.status }),
          updatedAt: new Date(),
          version: sql`${tenantMembership.version} + 1`,
        })
        .where(
          and(
            eq(tenantMembership.id, membershipId),
            eq(tenantMembership.tenantId, actor.tenantId),
            eq(tenantMembership.version, body.version),
          ),
        )
        .returning({ id: tenantMembership.id });
      if (!updated) throw versionConflict();
      if (roleIds) {
        await tx.delete(membershipRole).where(eq(membershipRole.membershipId, membershipId));
      }
      if (locationIds) {
        await tx
          .delete(membershipLocation)
          .where(eq(membershipLocation.membershipId, membershipId));
      }
      await this.assign(tx, actor.tenantId, membershipId, roleIds ?? [], locationIds ?? []);
    };

    if (roleIds || body.status === 'inactive') {
      await this.adminGuard.protect(tx, actor.tenantId, membershipId, apply);
    } else {
      await apply();
    }

    const [after] = await this.views(tx, actor.tenantId, membershipId);
    await this.audit.write(tx, {
      action: 'user.updated',
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      subjectType: 'tenant_membership',
      subjectId: membershipId,
      before,
      after,
    });
    return after!;
  }

  async resetPassword(tx: Tx, actor: Actor, membershipId: string): Promise<ResetPasswordResponse> {
    const [target] = await tx
      .select({ userId: tenantMembership.userId })
      .from(tenantMembership)
      .where(
        and(eq(tenantMembership.id, membershipId), eq(tenantMembership.tenantId, actor.tenantId)),
      );
    if (!target) throw notFound();

    // The account is global. A login another tenant created and this tenant only attached
    // must not be taken over by resetting its password.
    const [attached] = await tx
      .select({ id: auditEvent.id })
      .from(auditEvent)
      .where(
        and(
          eq(auditEvent.tenantId, actor.tenantId),
          eq(auditEvent.action, 'user.created'),
          eq(auditEvent.subjectId, membershipId),
          sql`${auditEvent.afterData}->>'attached' = 'true'`,
        ),
      );
    if (attached) throw conflict('shared_login');

    const temporaryPassword = generateTempPassword();
    const now = new Date();
    await tx
      .update(appUser)
      .set({
        passwordHash: await hashPassword(temporaryPassword),
        mustChangePassword: true,
        tempPasswordExpiresAt: new Date(now.getTime() + TEMP_PASSWORD_TTL_HOURS * 3_600_000),
        failedLoginCount: 0,
        updatedAt: now,
        version: sql`${appUser.version} + 1`,
      })
      .where(eq(appUser.id, target.userId));
    await this.sessions.revokeUserSessions(tx, target.userId, 'staff', now);
    await this.audit.write(tx, {
      action: 'user.password_reset',
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      subjectType: 'tenant_membership',
      subjectId: membershipId,
    });
    return { temporaryPassword };
  }

  private async assign(
    tx: Tx,
    tenantId: string,
    membershipId: string,
    roleIds: string[],
    locationIds: string[],
  ): Promise<void> {
    if (roleIds.length > 0) {
      await tx
        .insert(membershipRole)
        .values(roleIds.map((roleId) => ({ tenantId, membershipId, roleId })));
    }
    if (locationIds.length > 0) {
      await tx
        .insert(membershipLocation)
        .values(locationIds.map((locationId) => ({ tenantId, membershipId, locationId })));
    }
  }

  private async assertRoles(tx: Tx, tenantId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const rows = await tx
      .select({ id: tenantRole.id })
      .from(tenantRole)
      .where(and(eq(tenantRole.tenantId, tenantId), inArray(tenantRole.id, ids)));
    if (rows.length !== ids.length) throw notFound('role_not_found');
  }

  private async assertLocations(tx: Tx, tenantId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const rows = await tx
      .select({ id: location.id })
      .from(location)
      .where(and(eq(location.tenantId, tenantId), inArray(location.id, ids)));
    if (rows.length !== ids.length) throw notFound('location_not_found');
  }

  private async views(tx: Tx, tenantId: string, membershipId?: string): Promise<UserView[]> {
    const rows = await tx
      .select({
        membershipId: tenantMembership.id,
        userId: tenantMembership.userId,
        loginName: appUser.loginName,
        displayName: tenantMembership.displayName,
        status: tenantMembership.status,
        mustChangePassword: appUser.mustChangePassword,
        version: tenantMembership.version,
      })
      .from(tenantMembership)
      .innerJoin(appUser, eq(appUser.id, tenantMembership.userId))
      .where(
        and(
          eq(tenantMembership.tenantId, tenantId),
          membershipId ? eq(tenantMembership.id, membershipId) : undefined,
        ),
      )
      .orderBy(asc(tenantMembership.displayName), asc(tenantMembership.id));
    const roles = await tx
      .select({ membershipId: membershipRole.membershipId, id: membershipRole.roleId })
      .from(membershipRole)
      .where(eq(membershipRole.tenantId, tenantId));
    const locations = await tx
      .select({ membershipId: membershipLocation.membershipId, id: membershipLocation.locationId })
      .from(membershipLocation)
      .where(eq(membershipLocation.tenantId, tenantId));

    const group = (items: { membershipId: string; id: string }[]) => {
      const map = new Map<string, string[]>();
      for (const item of items)
        map.set(item.membershipId, [...(map.get(item.membershipId) ?? []), item.id]);
      return map;
    };
    const roleMap = group(roles);
    const locationMap = group(locations);
    return rows.map((row) => ({
      ...row,
      roleIds: roleMap.get(row.membershipId) ?? [],
      locationIds: locationMap.get(row.membershipId) ?? [],
    }));
  }
}
