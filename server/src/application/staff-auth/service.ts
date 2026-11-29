import {
  hashPassword,
  newSessionToken,
  tokenHash,
  validatePassword,
  verifyPassword,
} from "../../domain/staff-auth/password";
import {
  StaffAuthAudit,
  StaffAuthStore,
  StaffSession,
  StaffUser,
} from "../../ports/staff-auth/store";
export class StaffAuthFailure extends Error {
  constructor(readonly kind: "invalid" | "expired" | "change_required") {
    super(kind);
  }
}
export interface SessionResult {
  accessToken: string;
  refreshToken: string;
  mustChangePassword: boolean;
  userId: string;
}
const durationMs = 12 * 60 * 60 * 1000;
const accessDurationMs = 15 * 60 * 1000;
// Unknown login runs the same scrypt work as a valid account.
const dummy =
  "scrypt$131072$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
export class StaffAuthService {
  constructor(
    private readonly store: StaffAuthStore,
    private readonly audit: StaffAuthAudit,
  ) {}
  async recordRejectedSignIn(requestId: string): Promise<void> {
    await this.audit.record("auth.failure", null, requestId);
  }
  private requireSession(
    session: StaffSession | null,
    now: Date,
  ): StaffSession {
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= now ||
      session.user.status !== "active"
    )
      throw new StaffAuthFailure("invalid");
    return session;
  }
  private temporaryValid(user: StaffUser, now: Date): boolean {
    return (
      !user.mustChangePassword ||
      (user.tempPasswordExpiresAt !== null && user.tempPasswordExpiresAt > now)
    );
  }
  async signIn(
    login: string,
    password: string,
    requestId: string,
  ): Promise<SessionResult> {
    if (
      typeof login !== "string" ||
      login.length < 1 ||
      login.length > 128 ||
      !validatePassword(password)
    ) {
      await this.recordRejectedSignIn(requestId);
      throw new StaffAuthFailure("invalid");
    }
    let verifiedActor: string | null = null;
    try {
      const result = await this.store.transaction(async (tx) => {
        const user = await tx.userByLogin(login);
        const matches = await verifyPassword(
          password,
          user?.passwordHash ?? dummy,
        );
        if (!user || !matches || user.status !== "active")
          throw new StaffAuthFailure("invalid");
        verifiedActor = user.actorId;
        const now = new Date();
        if (!this.temporaryValid(user, now))
          throw new StaffAuthFailure("expired");
        const accessToken = newSessionToken(),
          refreshToken = newSessionToken();
        await tx.context(user.actorId, requestId, "auth.session.create", now);
        await tx.createSession(
          user.id,
          tokenHash(accessToken)!,
          tokenHash(refreshToken)!,
          new Date(now.getTime() + accessDurationMs),
          new Date(now.getTime() + durationMs),
          user.actorId,
          now,
        );
        await tx.recordAuthentication(user.actorId, requestId);
        return {
          accessToken,
          refreshToken,
          mustChangePassword: user.mustChangePassword,
          userId: user.id,
        };
      });
      return result;
    } catch (error) {
      if (error instanceof StaffAuthFailure)
        await this.audit.record("auth.failure", verifiedActor, requestId);
      throw error;
    }
  }
  async current(
    token: string,
    requireChanged = true,
  ): Promise<Omit<SessionResult, "accessToken" | "refreshToken">> {
    const { userId, mustChangePassword } = await this.currentIdentity(
      token,
      requireChanged,
    );
    return { userId, mustChangePassword };
  }
  async currentIdentity(
    token: string,
    requireChanged = true,
  ): Promise<{ userId: string; actorId: string; mustChangePassword: boolean }> {
    const hash = tokenHash(token);
    if (!hash) throw new StaffAuthFailure("invalid");
    return this.store.transaction(async (tx) => {
      const session = this.requireSession(
        await tx.sessionByHash("access", hash),
        new Date(),
      );
      if (!session.accessExpiresAt || session.accessExpiresAt <= new Date())
        throw new StaffAuthFailure("invalid");
      if (!this.temporaryValid(session.user, new Date()))
        throw new StaffAuthFailure("expired");
      if (requireChanged && session.user.mustChangePassword)
        throw new StaffAuthFailure("change_required");
      return {
        userId: session.user.id,
        actorId: session.user.actorId,
        mustChangePassword: session.user.mustChangePassword,
      };
    });
  }
  async refresh(token: string, requestId: string): Promise<SessionResult> {
    const hash = tokenHash(token);
    if (!hash) throw new StaffAuthFailure("invalid");
    return this.store.transaction(async (tx) => {
      const session = this.requireSession(
        await tx.sessionByHash("refresh", hash),
        new Date(),
      );
      const now = new Date();
      if (!this.temporaryValid(session.user, now))
        throw new StaffAuthFailure("expired");
      const accessToken = newSessionToken(),
        refreshToken = newSessionToken();
      await tx.context(
        session.user.actorId,
        requestId,
        "auth.session.rotate",
        now,
      );
      await tx.rotateSession(
        session.id,
        tokenHash(accessToken)!,
        tokenHash(refreshToken)!,
        new Date(now.getTime() + accessDurationMs),
        session.user.actorId,
        now,
      );
      return {
        accessToken,
        refreshToken,
        userId: session.user.id,
        mustChangePassword: session.user.mustChangePassword,
      };
    });
  }
  async changePassword(
    token: string,
    password: string,
    requestId: string,
  ): Promise<SessionResult> {
    if (!validatePassword(password)) throw new StaffAuthFailure("invalid");
    const hash = tokenHash(token);
    if (!hash) throw new StaffAuthFailure("invalid");
    const replacement = await hashPassword(password);
    return this.store.transaction(async (tx) => {
      const session = this.requireSession(
        await tx.sessionByHash("access", hash),
        new Date(),
      );
      const now = new Date();
      if (!this.temporaryValid(session.user, now))
        throw new StaffAuthFailure("expired");
      if (
        !session.accessExpiresAt ||
        session.accessExpiresAt <= now ||
        !session.user.mustChangePassword
      )
        throw new StaffAuthFailure("invalid");
      const accessToken = newSessionToken(),
        refreshToken = newSessionToken();
      await tx.context(
        session.user.actorId,
        requestId,
        "auth.password.change",
        now,
      );
      await tx.changePassword(
        session.user.id,
        replacement,
        session.user.actorId,
        now,
      );
      await tx.revokeOtherSessions(
        session.user.id,
        session.id,
        session.user.actorId,
        now,
      );
      await tx.rotateSession(
        session.id,
        tokenHash(accessToken)!,
        tokenHash(refreshToken)!,
        new Date(now.getTime() + accessDurationMs),
        session.user.actorId,
        now,
      );
      return {
        accessToken,
        refreshToken,
        userId: session.user.id,
        mustChangePassword: false,
      };
    });
  }
  async signOut(token: string, requestId: string): Promise<void> {
    const hash = tokenHash(token);
    if (!hash) throw new StaffAuthFailure("invalid");
    await this.store.transaction(async (tx) => {
      const session = this.requireSession(
        await tx.sessionByHash("access", hash),
        new Date(),
      );
      const now = new Date();
      if (!session.accessExpiresAt || session.accessExpiresAt <= now)
        throw new StaffAuthFailure("invalid");
      await tx.context(
        session.user.actorId,
        requestId,
        "auth.session.revoke",
        now,
      );
      await tx.revokeSession(session.id, session.user.actorId, now);
    });
  }
}
