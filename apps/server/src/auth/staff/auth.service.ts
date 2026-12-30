import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { AuthResponse, LoginRequest, PasswordChangeRequest } from '@ge/contracts';
import { eq, sql } from 'drizzle-orm';
import { AuditWriter } from '../../audit/audit.writer.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { appUser } from '../../db/schema/index.js';
import { TxRunner } from '../../db/tx/tx-runner.js';
import { hashPassword, verifyPassword } from '../../security/passwords.js';
import {
  hashRefreshToken,
  newRefreshToken,
  signAccess,
  verifyAccess,
  type AccessClaims,
} from '../../security/tokens.js';
import {
  SessionRepository,
  type SessionRow,
  type UserRow,
} from '../sessions/session.repository.js';
import { SessionViewService, type Selection } from './session-view.service.js';

export const STAFF_REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface Issued extends AuthResponse {
  /** Present when a new refresh token was created; the controller turns it into the cookie. */
  refreshToken?: string;
}

export interface Authenticated {
  claims: AccessClaims;
  user: UserRow;
  session: SessionRow;
}

const reject = (code: string) => new UnauthorizedException({ code });

let dummyHash: Promise<string> | undefined;
/** Verified against when the user is unknown, so unknown and wrong-password cost the same. */
const timingDummy = () => (dummyHash ??= hashPassword('timing-equaliser-password'));

@Injectable()
export class StaffAuthService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly txRunner: TxRunner,
    private readonly sessions: SessionRepository,
    private readonly views: SessionViewService,
    private readonly audit: AuditWriter,
  ) {}

  async login(requestId: string, body: LoginRequest): Promise<Issued> {
    const outcome = await this.txRunner.anonymous(requestId, async (tx) => {
      const user = await this.sessions.findUserByLoginName(tx, body.loginName);
      const eligible =
        user !== undefined &&
        user.status === 'active' &&
        !(await this.sessions.isPlatformAdmin(tx, user.id));
      const passwordOk = await verifyPassword(
        eligible ? user.passwordHash : await timingDummy(),
        body.password,
      );
      let failure: string | null = null;
      if (!eligible || !passwordOk) failure = 'invalid_credentials';
      else if (
        user.mustChangePassword &&
        user.tempPasswordExpiresAt &&
        user.tempPasswordExpiresAt.getTime() < Date.now()
      ) {
        failure = 'temporary_password_expired';
      }
      if (failure) {
        if (user) await this.sessions.recordFailedLogin(tx, user.id);
        await this.audit.write(tx, {
          action: 'auth.login.failed',
          actorUserId: user?.id ?? null,
          after: { loginName: body.loginName },
        });
        return { failure, user: null };
      }
      return { failure: null, user: user! };
    });
    if (outcome.user === null) throw reject(outcome.failure);
    const { user } = outcome;

    const issued = await this.txRunner.user({ userId: user.id, requestId }, async (tx) => {
      const selection = await this.views.resolve(tx, user.id);
      const refresh = newRefreshToken();
      const session = await this.sessions.create(tx, {
        userId: user.id,
        audience: 'staff',
        familyId: randomUUID(),
        activeTenantId: selection.tenantId,
        membershipId: selection.membershipId,
        activeLocationId: selection.locationId,
        refreshTokenHash: refresh.hash,
        expiresAt: new Date(Date.now() + STAFF_REFRESH_TTL_MS),
      });
      await this.sessions.resetFailedLogins(tx, user.id);
      await this.audit.write(tx, { action: 'auth.login.succeeded', actorUserId: user.id });
      return { selection, session, refreshToken: refresh.token };
    });
    return {
      ...(await this.issue(requestId, user, issued.session.id, issued.selection)),
      refreshToken: issued.refreshToken,
    };
  }

  async refresh(requestId: string, token: string | undefined): Promise<Issued> {
    if (!token) throw reject('unauthorized');
    const hash = hashRefreshToken(token);
    const known = await this.txRunner.anonymous(requestId, (tx) =>
      this.sessions.findByTokenHash(tx, hash),
    );
    if (known?.audience !== 'staff') throw reject('unauthorized');

    const outcome = await this.txRunner.user({ userId: known.userId, requestId }, async (tx) => {
      const now = new Date();
      const user = await this.sessions.findUserById(tx, known.userId);
      const replayed = known.revokedAt !== null || known.replacedAt !== null;
      if (replayed || !(await this.sessions.markReplaced(tx, known.id, now))) {
        await this.sessions.revokeFamily(tx, known.familyId, now);
        await this.audit.write(tx, {
          action: 'auth.refresh.rejected',
          actorUserId: known.userId,
          after: { reason: 'session_revoked' },
        });
        return { failure: 'session_revoked' } as const;
      }
      if (known.expiresAt.getTime() <= now.getTime() || user?.status !== 'active') {
        await this.sessions.revokeFamily(tx, known.familyId, now);
        await this.audit.write(tx, {
          action: 'auth.refresh.rejected',
          actorUserId: known.userId,
          after: { reason: 'unauthorized' },
        });
        return { failure: 'unauthorized' } as const;
      }
      const selection = await this.views.resolve(tx, user.id, {
        membershipId: known.membershipId,
        locationId: known.activeLocationId,
      });
      const next = newRefreshToken();
      const session = await this.sessions.create(tx, {
        userId: user.id,
        audience: 'staff',
        familyId: known.familyId,
        activeTenantId: selection.tenantId,
        membershipId: selection.membershipId,
        activeLocationId: selection.locationId,
        refreshTokenHash: next.hash,
        expiresAt: new Date(now.getTime() + STAFF_REFRESH_TTL_MS),
      });
      return { user, selection, session, refreshToken: next.token } as const;
    });
    if (outcome.failure) throw reject(outcome.failure);
    return {
      ...(await this.issue(requestId, outcome.user, outcome.session.id, outcome.selection)),
      refreshToken: outcome.refreshToken,
    };
  }

  async logout(requestId: string, token: string | undefined): Promise<void> {
    if (!token) return;
    await this.txRunner.anonymous(requestId, async (tx) => {
      const row = await this.sessions.findByTokenHash(tx, hashRefreshToken(token));
      if (row?.audience !== 'staff') return;
      await this.sessions.revokeFamily(tx, row.familyId, new Date());
      await this.audit.write(tx, { action: 'auth.logout', actorUserId: row.userId });
    });
  }

  /** Verifies the bearer token and that its session and user are still alive. */
  async authenticate(requestId: string, header: string | undefined): Promise<Authenticated> {
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) throw reject('unauthorized');
    let claims: AccessClaims;
    try {
      claims = await verifyAccess(token, 'ge-staff', this.env.JWT_SECRET);
    } catch {
      throw reject('unauthorized');
    }
    const found = await this.txRunner.anonymous(requestId, async (tx) => {
      const session = await this.sessions.findById(tx, claims.sid);
      const user = session ? await this.sessions.findUserById(tx, session.userId) : undefined;
      return { session, user };
    });
    const { session, user } = found;
    if (
      !session ||
      !user ||
      session.audience !== 'staff' ||
      session.userId !== claims.sub ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= Date.now() ||
      user.status !== 'active'
    ) {
      throw reject('unauthorized');
    }
    return { claims, user, session };
  }

  async me(requestId: string, auth: Authenticated) {
    const selection = await this.txRunner.user({ userId: auth.user.id, requestId }, (tx) =>
      this.views.resolve(tx, auth.user.id, {
        membershipId: auth.claims.mid,
        locationId: auth.claims.lid,
      }),
    );
    return this.views.view(requestId, auth.user, selection);
  }

  async changePassword(
    requestId: string,
    auth: Authenticated,
    body: PasswordChangeRequest,
  ): Promise<Issued> {
    const outcome = await this.txRunner.user({ userId: auth.user.id, requestId }, async (tx) => {
      const current = await this.sessions.findUserById(tx, auth.user.id);
      if (!current || !(await verifyPassword(current.passwordHash, body.currentPassword))) {
        await this.sessions.recordFailedLogin(tx, auth.user.id);
        return null;
      }
      const now = new Date();
      await tx
        .update(appUser)
        .set({
          passwordHash: await hashPassword(body.newPassword),
          mustChangePassword: false,
          tempPasswordExpiresAt: null,
          updatedAt: now,
          version: sql`${appUser.version} + 1`,
        })
        .where(eq(appUser.id, auth.user.id));
      await this.sessions.revokeUserSessions(tx, auth.user.id, 'staff', now, auth.session.familyId);
      await this.audit.write(tx, { action: 'auth.password.changed', actorUserId: auth.user.id });
      const user = await this.sessions.findUserById(tx, auth.user.id);
      const selection = await this.views.resolve(tx, auth.user.id, {
        membershipId: auth.claims.mid,
        locationId: auth.claims.lid,
      });
      return { user: user!, selection };
    });
    if (!outcome) throw reject('invalid_credentials');
    return this.issue(requestId, outcome.user, auth.session.id, outcome.selection);
  }

  async selectTenant(requestId: string, auth: Authenticated, tenantId: string): Promise<Issued> {
    const selection = await this.txRunner.user({ userId: auth.user.id, requestId }, async (tx) => {
      const all = await this.views.resolve(tx, auth.user.id);
      const membership = all.memberships.find((m) => m.tenantId === tenantId);
      if (!membership) return null;
      const chosen = await this.views.resolve(tx, auth.user.id, {
        membershipId: membership.membershipId,
      });
      await this.sessions.updateSelection(tx, auth.session.familyId, {
        activeTenantId: chosen.tenantId,
        membershipId: chosen.membershipId,
        activeLocationId: chosen.locationId,
      });
      await this.audit.write(tx, {
        action: 'auth.tenant.selected',
        actorUserId: auth.user.id,
        after: { tenantId: chosen.tenantId },
      });
      return chosen;
    });
    if (!selection) throw new NotFoundException({ code: 'tenant_not_found' });
    return this.issue(requestId, auth.user, auth.session.id, selection);
  }

  async selectLocation(
    requestId: string,
    auth: Authenticated,
    locationId: string,
  ): Promise<Issued> {
    const selection = await this.txRunner.user({ userId: auth.user.id, requestId }, async (tx) => {
      const current = await this.views.resolve(tx, auth.user.id, {
        membershipId: auth.claims.mid,
      });
      if (!current.membershipId) throw new ForbiddenException({ code: 'tenant_required' });
      const state = await this.views.locationState(tx, current.membershipId, locationId);
      if (state === 'unassigned') throw new ForbiddenException({ code: 'location_not_assigned' });
      if (state === 'inactive') throw new ConflictException({ code: 'location_inactive' });
      await this.sessions.updateSelection(tx, auth.session.familyId, {
        activeTenantId: current.tenantId,
        membershipId: current.membershipId,
        activeLocationId: locationId,
      });
      await this.audit.write(tx, {
        action: 'auth.location.selected',
        actorUserId: auth.user.id,
        locationId,
        after: { locationId },
      });
      return { ...current, locationId };
    });
    return this.issue(requestId, auth.user, auth.session.id, selection);
  }

  private async issue(
    requestId: string,
    user: UserRow,
    sessionId: string,
    selection: Selection,
  ): Promise<AuthResponse> {
    const claims: AccessClaims = { sub: user.id, sid: sessionId };
    if (selection.tenantId && selection.membershipId) {
      claims.tid = selection.tenantId;
      claims.mid = selection.membershipId;
      if (selection.locationId) claims.lid = selection.locationId;
    }
    if (user.mustChangePassword) claims.pwd = true;
    const [accessToken, session] = await Promise.all([
      signAccess(claims, 'ge-staff', this.env.JWT_SECRET),
      this.views.view(requestId, user, selection),
    ]);
    return { accessToken, session };
  }
}
