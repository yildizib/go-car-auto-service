import { Injectable } from '@nestjs/common';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { appUser, authSession, platformAdmin } from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';

export type UserRow = typeof appUser.$inferSelect;
export type SessionRow = typeof authSession.$inferSelect;
export type Audience = 'staff' | 'platform';

export interface NewSession {
  userId: string;
  audience: Audience;
  familyId: string;
  activeTenantId: string | null;
  membershipId: string | null;
  activeLocationId: string | null;
  refreshTokenHash: string;
  expiresAt: Date;
}

/** Access to the global identity tables; shared by staff and platform sign-in. */
@Injectable()
export class SessionRepository {
  async findUserByLoginName(tx: Tx, loginName: string): Promise<UserRow | undefined> {
    const [row] = await tx
      .select()
      .from(appUser)
      .where(sql`lower(${appUser.loginName}) = lower(${loginName})`);
    return row;
  }

  async findUserById(tx: Tx, userId: string): Promise<UserRow | undefined> {
    const [row] = await tx.select().from(appUser).where(eq(appUser.id, userId));
    return row;
  }

  async isPlatformAdmin(tx: Tx, userId: string): Promise<boolean> {
    const rows = await tx
      .select({ userId: platformAdmin.userId })
      .from(platformAdmin)
      .where(eq(platformAdmin.userId, userId));
    return rows.length > 0;
  }

  async recordFailedLogin(tx: Tx, userId: string): Promise<void> {
    await tx
      .update(appUser)
      .set({ failedLoginCount: sql`${appUser.failedLoginCount} + 1` })
      .where(eq(appUser.id, userId));
  }

  async resetFailedLogins(tx: Tx, userId: string): Promise<void> {
    await tx.update(appUser).set({ failedLoginCount: 0 }).where(eq(appUser.id, userId));
  }

  async create(tx: Tx, session: NewSession): Promise<SessionRow> {
    const [row] = await tx.insert(authSession).values(session).returning();
    return row!;
  }

  async findById(tx: Tx, id: string): Promise<SessionRow | undefined> {
    const [row] = await tx.select().from(authSession).where(eq(authSession.id, id));
    return row;
  }

  async findByTokenHash(tx: Tx, hash: string): Promise<SessionRow | undefined> {
    const [row] = await tx.select().from(authSession).where(eq(authSession.refreshTokenHash, hash));
    return row;
  }

  /**
   * Marks a still-current session as replaced. Returns false when someone else already rotated
   * or revoked it, which the caller must treat as a replayed token.
   */
  async markReplaced(tx: Tx, id: string, now: Date): Promise<boolean> {
    const rows = await tx
      .update(authSession)
      .set({ replacedAt: now, lastUsedAt: now })
      .where(
        and(eq(authSession.id, id), isNull(authSession.replacedAt), isNull(authSession.revokedAt)),
      )
      .returning({ id: authSession.id });
    return rows.length > 0;
  }

  /** Applies to the live (not yet replaced) session of the family, so a stale token cannot lose it. */
  async updateSelection(
    tx: Tx,
    familyId: string,
    selection: {
      activeTenantId: string | null;
      membershipId: string | null;
      activeLocationId: string | null;
    },
  ): Promise<void> {
    await tx
      .update(authSession)
      .set(selection)
      .where(
        and(
          eq(authSession.familyId, familyId),
          isNull(authSession.replacedAt),
          isNull(authSession.revokedAt),
        ),
      );
  }

  async revokeFamily(tx: Tx, familyId: string, now: Date): Promise<void> {
    await tx
      .update(authSession)
      .set({ revokedAt: now })
      .where(and(eq(authSession.familyId, familyId), isNull(authSession.revokedAt)));
  }

  /** Revokes every session of the user, optionally keeping one family alive. */
  async revokeUserSessions(
    tx: Tx,
    userId: string,
    audience: Audience,
    now: Date,
    exceptFamilyId?: string,
  ): Promise<void> {
    await tx
      .update(authSession)
      .set({ revokedAt: now })
      .where(
        and(
          eq(authSession.userId, userId),
          eq(authSession.audience, audience),
          isNull(authSession.revokedAt),
          exceptFamilyId ? ne(authSession.familyId, exceptFamilyId) : undefined,
        ),
      );
  }
}
