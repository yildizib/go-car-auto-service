export interface PlatformTokens {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: string;
  refreshExpiresAt: string;
}
export interface PlatformPrincipal {
  adminId: string;
  actorId: string;
  loginName: string;
}
export interface PlatformAuthPort {
  begin(
    login: string,
    password: string,
    requestId: string,
  ): Promise<string | null>;
  verify(
    challenge: string,
    code: string,
    requestId: string,
  ): Promise<PlatformTokens | null>;
  refresh(token: string, requestId: string): Promise<PlatformTokens | null>;
  current(token: string): Promise<PlatformPrincipal | null>;
  signOut(token: string, requestId: string): Promise<boolean>;
}

/** A named operation set: SQL, connection and transaction lifetime stay in the adapter. */
export interface PlatformOperationArgs {
  lockAccount: [string];
  recordPasswordFailure: [string, number, string | null, string, string];
  clearPasswordFailures: [string, string, string];
  createChallenge: [string, string, string, string, string];
  lockChallenge: [string];
  recordChallengeFailure: [string, string, string];
  recordMfaFailure: [string, number, string | null, string, string];
  acceptMfa: [string, string, string, string];
  consumeChallenge: [string, string, string];
  createSession: [string, string, string, string, string, string, string];
  lockRefreshSession: [string];
  rotateSession: [string, string, string, string, string, string];
  findAccessSession: [string];
  lockAccessSession: [string];
  revokeSession: [string, string, string];
}
export type PlatformOperation = keyof PlatformOperationArgs;
export interface PlatformRow {
  id: string;
  actor_id: string;
  login_name: string;
  password_hash: string;
  status: string;
  mfa_secret_ciphertext: Buffer;
  mfa_secret_nonce: Buffer;
  mfa_secret_tag: Buffer;
  mfa_last_step: string | null;
  mfa_failures: number;
  password_failures: number;
  mfa_locked_until: Date | null;
  password_locked_until: Date | null;
  challenge_id: string;
  challenge_expires: Date;
  consumed_at: Date | null;
  failed_attempts: number;
  session_id: string;
  expires_at: Date;
  access_expires_at: Date | null;
  revoked_at: Date | null;
}
/** Each read exposes only the fields selected by that operation. */
export interface PlatformOperationRows {
  lockAccount: Pick<
    PlatformRow,
    | "id"
    | "actor_id"
    | "password_hash"
    | "status"
    | "mfa_secret_ciphertext"
    | "mfa_locked_until"
    | "password_locked_until"
    | "password_failures"
  >;
  lockChallenge: Pick<
    PlatformRow,
    | "id"
    | "actor_id"
    | "status"
    | "mfa_secret_ciphertext"
    | "mfa_secret_nonce"
    | "mfa_secret_tag"
    | "mfa_last_step"
    | "mfa_failures"
    | "mfa_locked_until"
    | "password_locked_until"
    | "challenge_id"
    | "challenge_expires"
    | "consumed_at"
    | "failed_attempts"
  >;
  lockRefreshSession: Pick<
    PlatformRow,
    "session_id" | "expires_at" | "revoked_at" | "status" | "actor_id"
  >;
  findAccessSession: Pick<
    PlatformRow,
    | "id"
    | "login_name"
    | "status"
    | "actor_id"
    | "revoked_at"
    | "access_expires_at"
    | "expires_at"
  >;
  lockAccessSession: Pick<
    PlatformRow,
    | "id"
    | "status"
    | "actor_id"
    | "revoked_at"
    | "access_expires_at"
    | "expires_at"
  >;
  recordPasswordFailure: never;
  clearPasswordFailures: never;
  createChallenge: never;
  recordChallengeFailure: never;
  recordMfaFailure: never;
  acceptMfa: never;
  consumeChallenge: never;
  createSession: never;
  rotateSession: never;
  revokeSession: never;
}
export interface PlatformTransaction {
  query<K extends PlatformOperation>(
    operation: K,
    values: PlatformOperationArgs[K],
  ): Promise<{ rows: PlatformOperationRows[K][] }>;
  freshTime(): Promise<Date>;
  setActor(actor: string): Promise<void>;
  event(
    actor: string,
    action: "auth.success" | "auth.failure",
    requestId: string,
  ): Promise<void>;
}
export interface PlatformTransactionPort {
  run<T>(
    requestId: string,
    action: string,
    body: (tx: PlatformTransaction, time: Date, system: string) => Promise<T>,
  ): Promise<T>;
}
