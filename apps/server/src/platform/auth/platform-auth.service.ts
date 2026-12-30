import { randomUUID } from 'node:crypto';
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { PlatformAdminView, PlatformSessionResponse } from '@ge/contracts';
import { and, eq, lt } from 'drizzle-orm';
import { AuditWriter } from '../../audit/audit.writer.js';
import {
  SessionRepository,
  type SessionRow,
  type UserRow,
} from '../../auth/sessions/session.repository.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { platformAdmin } from '../../db/schema/index.js';
import { TxRunner, type Tx } from '../../db/tx/tx-runner.js';
import { hashPassword, verifyPassword } from '../../security/passwords.js';
import { openSecret } from '../../security/secret-box.js';
import {
  hashRefreshToken,
  newRefreshToken,
  signAccess,
  signChallenge,
  verifyAccess,
  verifyChallenge,
  type AccessClaims,
} from '../../security/tokens.js';
import { verifyTotp } from '../../security/totp.js';

export const PLATFORM_REFRESH_TTL_MS = 12 * 60 * 60 * 1000;

export interface PlatformIssued extends PlatformSessionResponse {
  refreshToken?: string;
}

export interface PlatformAuthenticated {
  claims: AccessClaims;
  user: UserRow;
  session: SessionRow;
}

const reject = (code: string) => new UnauthorizedException({ code });

let dummyHash: Promise<string> | undefined;
const timingDummy = () => (dummyHash ??= hashPassword('timing-equaliser-password'));

@Injectable()
export class PlatformAuthService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly txRunner: TxRunner,
    private readonly sessions: SessionRepository,
    private readonly audit: AuditWriter,
  ) {}

  /** Password step: yields a five-minute challenge, never a session. */
  async login(requestId: string, loginName: string, password: string): Promise<string> {
    const outcome = await this.txRunner.anonymous(requestId, async (tx) => {
      const user = await this.sessions.findUserByLoginName(tx, loginName);
      const admin = user ? await this.findAdmin(tx, user.id) : undefined;
      const eligible = user?.status === 'active' && admin?.status === 'active';
      const passwordOk = await verifyPassword(
        eligible ? user.passwordHash : await timingDummy(),
        password,
      );
      if (!eligible || !passwordOk) {
        if (user) await this.sessions.recordFailedLogin(tx, user.id);
        await this.audit.write(tx, {
          action: 'platform.login.failed',
          actorUserId: user?.id ?? null,
        });
        return null;
      }
      return user.id;
    });
    if (!outcome) throw reject('invalid_credentials');
    return signChallenge(outcome, this.env.PLATFORM_JWT_SECRET);
  }

  /** TOTP step: the only way to a platform session. */
  async completeTotp(
    requestId: string,
    challengeToken: string,
    code: string,
  ): Promise<PlatformIssued> {
    let userId: string;
    try {
      userId = (await verifyChallenge(challengeToken, this.env.PLATFORM_JWT_SECRET)).sub;
    } catch {
      throw reject('invalid_credentials');
    }
    const outcome = await this.txRunner.platform({ userId, requestId }, async (tx) => {
      const user = await this.sessions.findUserById(tx, userId);
      const admin = await this.findAdmin(tx, userId);
      const eligible = user?.status === 'active' && admin?.status === 'active';
      const step = eligible
        ? verifyTotp(
            openSecret(admin.totpSecretEnc, this.env.TOTP_ENCRYPTION_KEY),
            code,
            new Date(),
            admin.totpLastStep,
          )
        : null;
      // Conditional update: two requests racing with the same code cannot both win.
      const claimed =
        step !== null &&
        (
          await tx
            .update(platformAdmin)
            .set({ totpLastStep: step })
            .where(and(eq(platformAdmin.userId, userId), lt(platformAdmin.totpLastStep, step)))
            .returning({ userId: platformAdmin.userId })
        ).length === 1;
      if (!eligible || step === null || !claimed) {
        await this.audit.write(tx, { action: 'platform.mfa.failed', actorUserId: userId });
        return null;
      }
      const refresh = newRefreshToken();
      const session = await this.sessions.create(tx, {
        userId,
        audience: 'platform',
        familyId: randomUUID(),
        activeTenantId: null,
        membershipId: null,
        activeLocationId: null,
        refreshTokenHash: refresh.hash,
        expiresAt: new Date(Date.now() + PLATFORM_REFRESH_TTL_MS),
      });
      await this.sessions.resetFailedLogins(tx, userId);
      await this.audit.write(tx, { action: 'platform.login.succeeded', actorUserId: userId });
      return { user: user, session, refreshToken: refresh.token };
    });
    if (!outcome) throw reject('invalid_credentials');
    return {
      ...(await this.issue(outcome.user, outcome.session.id)),
      refreshToken: outcome.refreshToken,
    };
  }

  async refresh(requestId: string, token: string | undefined): Promise<PlatformIssued> {
    if (!token) throw reject('unauthorized');
    const known = await this.txRunner.anonymous(requestId, (tx) =>
      this.sessions.findByTokenHash(tx, hashRefreshToken(token)),
    );
    if (known?.audience !== 'platform') throw reject('unauthorized');

    const outcome = await this.txRunner.platform(
      { userId: known.userId, requestId },
      async (tx) => {
        const now = new Date();
        const user = await this.sessions.findUserById(tx, known.userId);
        const admin = await this.findAdmin(tx, known.userId);
        const replayed = known.revokedAt !== null || known.replacedAt !== null;
        if (replayed || !(await this.sessions.markReplaced(tx, known.id, now))) {
          await this.sessions.revokeFamily(tx, known.familyId, now);
          await this.audit.write(tx, {
            action: 'platform.refresh.rejected',
            actorUserId: known.userId,
            after: { reason: 'session_revoked' },
          });
          return { failure: 'session_revoked' } as const;
        }
        if (
          known.expiresAt.getTime() <= now.getTime() ||
          user?.status !== 'active' ||
          admin?.status !== 'active'
        ) {
          await this.sessions.revokeFamily(tx, known.familyId, now);
          await this.audit.write(tx, {
            action: 'platform.refresh.rejected',
            actorUserId: known.userId,
            after: { reason: 'unauthorized' },
          });
          return { failure: 'unauthorized' } as const;
        }
        const next = newRefreshToken();
        const session = await this.sessions.create(tx, {
          userId: user.id,
          audience: 'platform',
          familyId: known.familyId,
          activeTenantId: null,
          membershipId: null,
          activeLocationId: null,
          refreshTokenHash: next.hash,
          expiresAt: new Date(now.getTime() + PLATFORM_REFRESH_TTL_MS),
        });
        return { user, session, refreshToken: next.token } as const;
      },
    );
    if (outcome.failure) throw reject(outcome.failure);
    return {
      ...(await this.issue(outcome.user, outcome.session.id)),
      refreshToken: outcome.refreshToken,
    };
  }

  /** Ends the signed-in session's whole family. */
  async logout(requestId: string, auth: PlatformAuthenticated): Promise<void> {
    await this.txRunner.platform({ userId: auth.user.id, requestId }, async (tx) => {
      await this.sessions.revokeFamily(tx, auth.session.familyId, new Date());
      await this.audit.write(tx, { action: 'platform.logout', actorUserId: auth.user.id });
    });
  }

  /** Verifies the bearer token and that the session, user and admin are still alive. */
  async authenticate(
    requestId: string,
    header: string | undefined,
  ): Promise<PlatformAuthenticated> {
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) throw reject('unauthorized');
    let claims: AccessClaims;
    try {
      claims = await verifyAccess(token, 'ge-platform', this.env.PLATFORM_JWT_SECRET);
    } catch {
      throw reject('unauthorized');
    }
    const found = await this.txRunner.platform({ userId: claims.sub, requestId }, async (tx) => {
      const session = await this.sessions.findById(tx, claims.sid);
      const user = session ? await this.sessions.findUserById(tx, session.userId) : undefined;
      const admin = user ? await this.findAdmin(tx, user.id) : undefined;
      return { session, user, admin };
    });
    const { session, user, admin } = found;
    if (
      !session ||
      !user ||
      session.audience !== 'platform' ||
      session.userId !== claims.sub ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= Date.now() ||
      user.status !== 'active' ||
      admin?.status !== 'active'
    ) {
      throw reject('unauthorized');
    }
    return { claims, user, session };
  }

  view(auth: PlatformAuthenticated): PlatformAdminView {
    return { id: auth.user.id, loginName: auth.user.loginName };
  }

  private async findAdmin(tx: Tx, userId: string) {
    const [row] = await tx.select().from(platformAdmin).where(eq(platformAdmin.userId, userId));
    return row;
  }

  private async issue(user: UserRow, sessionId: string): Promise<PlatformSessionResponse> {
    const accessToken = await signAccess(
      { sub: user.id, sid: sessionId },
      'ge-platform',
      this.env.PLATFORM_JWT_SECRET,
    );
    return { accessToken, admin: { id: user.id, loginName: user.loginName } };
  }
}
