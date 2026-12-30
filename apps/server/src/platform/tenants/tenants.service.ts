import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { ProvisionTenantRequest, ProvisionTenantResponse, TenantSummary } from '@ge/contracts';
import { desc, eq, sql } from 'drizzle-orm';
import { AuditWriter } from '../../audit/audit.writer.js';
import {
  appUser,
  location,
  membershipLocation,
  membershipRole,
  rolePermission,
  tenant,
  tenantMembership,
  tenantRole,
} from '../../db/schema/index.js';
import { DEFAULT_ROLES } from '../../db/schema/permissions-catalog.js';
import { TxRunner, type Tx } from '../../db/tx/tx-runner.js';
import { hashPassword } from '../../security/passwords.js';
import { generateTempPassword, TEMP_PASSWORD_TTL_HOURS } from '../../security/temp-password.js';
import { conflict, isUniqueViolation, notFound } from '../../tenant-admin/common.js';

@Injectable()
export class TenantsService {
  constructor(
    private readonly txRunner: TxRunner,
    private readonly audit: AuditWriter,
  ) {}

  list(requestId: string, actorUserId: string): Promise<TenantSummary[]> {
    return this.txRunner.platform({ userId: actorUserId, requestId }, (tx) => this.summaries(tx));
  }

  /** Everything happens in one platform transaction, so a failure leaves no half-built tenant. */
  provision(
    requestId: string,
    actorUserId: string,
    body: ProvisionTenantRequest,
  ): Promise<ProvisionTenantResponse> {
    return this.txRunner.platform({ userId: actorUserId, requestId }, async (tx) => {
      const tenantId = randomUUID();
      await tx
        .insert(tenant)
        .values({ id: tenantId, name: body.name, defaultLocale: body.defaultLocale });
      const [site] = await tx
        .insert(location)
        .values({ tenantId, name: body.location.name, timeZone: body.location.timeZone })
        .returning({ id: location.id });

      let protectedRoleId = '';
      for (const role of DEFAULT_ROLES) {
        const [row] = await tx
          .insert(tenantRole)
          .values({ tenantId, name: role.name, protectedAdmin: role.protectedAdmin })
          .returning({ id: tenantRole.id });
        await tx.insert(rolePermission).values(
          role.permissions.map((permissionKey) => ({
            tenantId,
            roleId: row!.id,
            permissionKey,
          })),
        );
        if (role.protectedAdmin) protectedRoleId = row!.id;
      }

      const temporaryPassword = generateTempPassword();
      let userId: string;
      try {
        const [user] = await tx
          .insert(appUser)
          .values({
            loginName: body.admin.loginName,
            passwordHash: await hashPassword(temporaryPassword),
            mustChangePassword: true,
            tempPasswordExpiresAt: new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 3_600_000),
          })
          .returning({ id: appUser.id });
        userId = user!.id;
      } catch (error) {
        // Provisioning never attaches an existing login: that would let a platform typo hand
        // another tenant's user to a new tenant.
        if (isUniqueViolation(error)) throw conflict('login_taken');
        throw error;
      }
      const [membership] = await tx
        .insert(tenantMembership)
        .values({ tenantId, userId, displayName: body.admin.displayName })
        .returning({ id: tenantMembership.id });
      await tx
        .insert(membershipRole)
        .values({ tenantId, membershipId: membership!.id, roleId: protectedRoleId });
      await tx
        .insert(membershipLocation)
        .values({ tenantId, membershipId: membership!.id, locationId: site!.id });

      await this.audit.write(tx, {
        action: 'platform.tenant.provisioned',
        tenantId,
        actorUserId,
        subjectType: 'tenant',
        subjectId: tenantId,
        after: {
          name: body.name,
          defaultLocale: body.defaultLocale,
          location: body.location,
          adminLoginName: body.admin.loginName,
        },
      });

      const [summary] = await this.summaries(tx, tenantId);
      return {
        tenant: summary!,
        adminLoginName: body.admin.loginName,
        temporaryPassword,
      };
    });
  }

  /** One tenant's summary; the caller's transaction decides what else it may do. */
  async summaryOf(tx: Tx, tenantId: string): Promise<TenantSummary> {
    const [summary] = await this.summaries(tx, tenantId);
    if (!summary) throw notFound();
    return summary;
  }

  private async summaries(tx: Tx, tenantId?: string): Promise<TenantSummary[]> {
    const rows = await tx
      .select({
        id: tenant.id,
        name: tenant.name,
        status: tenant.status,
        defaultLocale: tenant.defaultLocale,
        createdAt: tenant.createdAt,
        locationCount: sql<number>`(select count(*)::int from location l
          where l.tenant_id = tenant.id and l.status = 'active')`,
        activeUserCount: sql<number>`(select count(*)::int from tenant_membership m
          join app_user u on u.id = m.user_id
          where m.tenant_id = tenant.id and m.status = 'active' and u.status = 'active')`,
      })
      .from(tenant)
      .where(tenantId ? eq(tenant.id, tenantId) : undefined)
      .orderBy(desc(tenant.createdAt), tenant.name);
    return rows.map((row) => ({
      ...row,
      defaultLocale: row.defaultLocale as TenantSummary['defaultLocale'],
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
