import {
  challengeUsable,
  failedAttempt,
  passwordUsable,
  sessionExpiry,
  sessionUsable,
} from "../src/domain/platform-auth/policy";

describe("platform authentication policy", () => {
  const now = new Date("2026-01-01T00:00:00.000Z");
  const active = {
    status: "active",
    mfa_secret_ciphertext: Buffer.from("x"),
    mfa_locked_until: null,
    password_locked_until: null,
  };
  it("locks the fifth failure for ten minutes", () => {
    expect(failedAttempt(3, now)).toEqual({ failures: 4, lockedUntil: null });
    expect(failedAttempt(4, now)).toEqual({
      failures: 0,
      lockedUntil: "2026-01-01T00:10:00.000Z",
    });
    expect(
      passwordUsable(
        { ...active, mfa_locked_until: "2026-01-01T00:00:01.000Z" },
        now,
      ),
    ).toBe(false);
    expect(passwordUsable(active, now)).toBe(true);
  });
  it("rejects consumed, exhausted and expired challenges", () => {
    const challenge = {
      ...active,
      consumed_at: null,
      failed_attempts: 0,
      challenge_expires: "2026-01-01T00:00:01.000Z",
    };
    expect(challengeUsable(challenge, now)).toBe(true);
    expect(challengeUsable({ ...challenge, failed_attempts: 5 }, now)).toBe(
      false,
    );
    expect(challengeUsable({ ...challenge, consumed_at: now }, now)).toBe(
      false,
    );
    expect(challengeUsable({ ...challenge, challenge_expires: now }, now)).toBe(
      false,
    );
  });
  it("requires active unrevoked sessions and bounds access by refresh expiry", () => {
    const session = {
      status: "active",
      revoked_at: null,
      expires_at: "2026-01-01T00:05:00.000Z",
      access_expires_at: "2026-01-01T00:01:00.000Z",
    };
    expect(sessionUsable(session, now, true)).toBe(true);
    expect(
      sessionUsable({ ...session, access_expires_at: now }, now, true),
    ).toBe(false);
    expect(sessionUsable({ ...session, revoked_at: now }, now, false)).toBe(
      false,
    );
    expect(sessionExpiry(now, session.expires_at).accessExpiresAt).toBe(
      session.expires_at,
    );
  });
});
