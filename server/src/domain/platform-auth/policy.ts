/** Pure authentication policy. Persistence locks records before invoking these rules. */
export const challengeLifetime = 5 * 60_000;
export const accessLifetime = 15 * 60_000;
export const refreshLifetime = 8 * 60 * 60_000;
const lockLifetime = 10 * 60_000;
const attemptLimit = 5;
export const tokenFormat = /^[A-Za-z0-9_-]{43}$/;

export interface AccountState {
  status: string;
  mfa_secret_ciphertext: Buffer | null;
  mfa_locked_until: Date | string | null;
  password_locked_until: Date | string | null;
}
export interface ChallengeState extends AccountState {
  consumed_at: Date | string | null;
  failed_attempts: number;
  challenge_expires: Date | string;
}
export interface SessionState {
  status: string;
  revoked_at: Date | string | null;
  expires_at: Date | string;
  access_expires_at?: Date | string | null;
}
const milliseconds = (value: Date | string) => new Date(value).getTime();
export function locked(until: Date | string | null, now: Date): boolean {
  return !!until && milliseconds(until) > now.getTime();
}
export function passwordUsable(
  account: AccountState | undefined,
  now: Date,
): boolean {
  return (
    !!account &&
    account.status === "active" &&
    !!account.mfa_secret_ciphertext &&
    !locked(account.mfa_locked_until, now) &&
    !locked(account.password_locked_until, now)
  );
}
export function challengeUsable(
  challenge: ChallengeState | undefined,
  now: Date,
): boolean {
  return (
    !!challenge &&
    challenge.status === "active" &&
    !challenge.consumed_at &&
    challenge.failed_attempts < attemptLimit &&
    !locked(challenge.mfa_locked_until, now) &&
    milliseconds(challenge.challenge_expires) > now.getTime() &&
    !!challenge.mfa_secret_ciphertext
  );
}
export function sessionUsable(
  session: SessionState | undefined,
  now: Date,
  access: boolean,
): boolean {
  return (
    !!session &&
    session.status === "active" &&
    !session.revoked_at &&
    milliseconds(session.expires_at) > now.getTime() &&
    (!access ||
      (!!session.access_expires_at &&
        milliseconds(session.access_expires_at) > now.getTime()))
  );
}
export function failedAttempt(
  failures: number,
  now: Date,
): { failures: number; lockedUntil: string | null } {
  return failures + 1 >= attemptLimit
    ? {
        failures: 0,
        lockedUntil: new Date(now.getTime() + lockLifetime).toISOString(),
      }
    : { failures: failures + 1, lockedUntil: null };
}
export function sessionExpiry(
  now: Date,
  currentExpiry?: Date | string,
): { accessExpiresAt: string; refreshExpiresAt: string } {
  const refresh = currentExpiry
    ? milliseconds(currentExpiry)
    : now.getTime() + refreshLifetime;
  return {
    accessExpiresAt: new Date(
      Math.min(now.getTime() + accessLifetime, refresh),
    ).toISOString(),
    refreshExpiresAt: new Date(refresh).toISOString(),
  };
}
