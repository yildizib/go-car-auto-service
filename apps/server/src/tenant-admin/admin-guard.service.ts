import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { appUser, membershipRole, tenantMembership, tenantRole } from '../db/schema/index.js';
import type { Tx } from '../db/tx/tx-runner.js';
import { conflict } from './common.js';

/**
 * Keeps at least one active administrator per tenant. Every change that could remove one first
 * locks the tenant's protected role row, so two concurrent removals are serialized and the
 * second one sees the first one's result.
 */
@Injectable()
export class AdminGuardService {
  /**
   * Runs `apply` and rejects with 409 `last_admin` when it leaves the tenant without an active
   * holder of the protected admin role while `membershipId` was one before.
   */
  async protect(
    tx: Tx,
    tenantId: string,
    membershipId: string,
    apply: () => Promise<void>,
  ): Promise<void> {
    const [role] = await tx
      .select({ id: tenantRole.id })
      .from(tenantRole)
      .where(and(eq(tenantRole.tenantId, tenantId), eq(tenantRole.protectedAdmin, true)))
      .for('update');
    if (!role) return apply();

    const wasAdmin = await this.holderCount(tx, tenantId, role.id, membershipId);
    await apply();
    if (wasAdmin > 0 && (await this.holderCount(tx, tenantId, role.id)) === 0) {
      throw conflict('last_admin');
    }
  }

  private async holderCount(
    tx: Tx,
    tenantId: string,
    roleId: string,
    membershipId?: string,
  ): Promise<number> {
    const [row] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(membershipRole)
      .innerJoin(tenantMembership, eq(tenantMembership.id, membershipRole.membershipId))
      .innerJoin(appUser, eq(appUser.id, tenantMembership.userId))
      .where(
        and(
          eq(membershipRole.tenantId, tenantId),
          eq(membershipRole.roleId, roleId),
          eq(tenantMembership.status, 'active'),
          eq(appUser.status, 'active'),
          membershipId ? eq(membershipRole.membershipId, membershipId) : undefined,
        ),
      );
    return row?.n ?? 0;
  }
}
