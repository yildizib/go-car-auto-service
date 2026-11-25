export interface StaffUser {
  id: string;
  actorId: string;
  loginName: string;
  passwordHash: string;
  status: string;
  mustChangePassword: boolean;
  tempPasswordExpiresAt: Date | null;
}
export interface StaffSession {
  id: string;
  user: StaffUser;
  expiresAt: Date;
  accessExpiresAt: Date | null;
  revokedAt: Date | null;
}
export interface StaffAuthTransaction {
  userByLogin(login: string): Promise<StaffUser | null>;
  sessionByHash(
    kind: "access" | "refresh",
    hash: string,
  ): Promise<StaffSession | null>;
  context(
    actorId: string,
    requestId: string,
    action: string,
    instant: Date,
  ): Promise<void>;
  recordAuthentication(actorId: string, requestId: string): Promise<void>;
  createSession(
    userId: string,
    accessHash: string,
    refreshHash: string,
    accessExpiresAt: Date,
    expiresAt: Date,
    actor: string,
    at: Date,
  ): Promise<void>;
  rotateSession(
    sessionId: string,
    accessHash: string,
    refreshHash: string,
    accessExpiresAt: Date,
    actor: string,
    at: Date,
  ): Promise<void>;
  changePassword(
    userId: string,
    hash: string,
    actor: string,
    at: Date,
  ): Promise<void>;
  revokeOtherSessions(
    userId: string,
    exceptSessionId: string,
    actor: string,
    at: Date,
  ): Promise<void>;
  revokeSession(sessionId: string, actor: string, at: Date): Promise<void>;
}
export interface StaffAuthStore {
  transaction<T>(work: (tx: StaffAuthTransaction) => Promise<T>): Promise<T>;
}
export interface StaffAuthAudit {
  record(
    action: "auth.success" | "auth.failure",
    actorId: string | null,
    requestId: string,
  ): Promise<void>;
}
