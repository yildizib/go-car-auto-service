import {
  decryptSecret,
  hashPassword,
  hashToken,
  newToken,
  verifyPassword,
} from "../../domain/platform-auth/crypto";
import { matchTotp } from "../../domain/platform-auth/totp";
import {
  challengeLifetime,
  challengeUsable,
  failedAttempt,
  locked,
  passwordUsable,
  sessionExpiry,
  sessionUsable,
  tokenFormat,
} from "../../domain/platform-auth/policy";
import {
  PlatformAuthPort,
  PlatformTransactionPort,
  PlatformPrincipal,
  PlatformTokens,
} from "../../ports/platform-auth/platform-auth";

const dummyHash = hashPassword("not-a-user-password");

export class PlatformAuth implements PlatformAuthPort {
  constructor(
    private readonly store: PlatformTransactionPort,
    private readonly key: Buffer,
  ) {
    if (key.length !== 32) throw new Error("Invalid platform auth key");
  }
  async begin(
    login: string,
    password: string,
    requestId: string,
  ): Promise<string | null> {
    if (
      typeof login !== "string" ||
      typeof password !== "string" ||
      login.length > 256 ||
      password.length > 1024
    )
      return null;
    return this.store.run(
      requestId,
      "platform.auth.password",
      async (c, time, system) => {
        const admin = (await c.query("lockAccount", [login])).rows[0];
        const valid = await verifyPassword(
          password,
          admin?.password_hash ?? (await dummyHash),
        );
        time = await c.freshTime();
        const usable = passwordUsable(admin, time);
        if (!valid || !usable) {
          if (admin && !valid && !locked(admin.password_locked_until, time)) {
            await c.setActor(admin.actor_id);
            const failure = failedAttempt(admin.password_failures, time);
            await c.query("recordPasswordFailure", [
              admin.id,
              failure.failures,
              failure.lockedUntil,
              time.toISOString(),
              admin.actor_id,
            ]);
          }
          await c.event(admin?.actor_id ?? system, "auth.failure", requestId);
          return null;
        }
        await c.setActor(admin.actor_id);
        await c.query("clearPasswordFailures", [
          admin.id,
          time.toISOString(),
          admin.actor_id,
        ]);
        const challenge = newToken();
        await c.query("createChallenge", [
          admin.id,
          hashToken(challenge),
          new Date(time.getTime() + challengeLifetime).toISOString(),
          time.toISOString(),
          admin.actor_id,
        ]);
        return challenge;
      },
    );
  }
  async verify(
    challenge: string,
    code: string,
    requestId: string,
  ): Promise<PlatformTokens | null> {
    if (!tokenFormat.test(challenge) || !/^\d{6}$/.test(code)) return null;
    return this.store.run(
      requestId,
      "platform.auth.mfa",
      async (c, time, system) => {
        const row = (await c.query("lockChallenge", [hashToken(challenge)]))
          .rows[0];
        time = await c.freshTime();
        if (!challengeUsable(row, time)) {
          await c.event(row?.actor_id ?? system, "auth.failure", requestId);
          return null;
        }
        await c.setActor(row.actor_id);
        const secret = decryptSecret(
          row.mfa_secret_ciphertext,
          row.mfa_secret_nonce,
          row.mfa_secret_tag,
          this.key,
        );
        const step = matchTotp(
          secret,
          code,
          time.getTime(),
          row.mfa_last_step === null ? null : BigInt(row.mfa_last_step),
        );
        secret.fill(0);
        if (step === null) {
          await c.query("recordChallengeFailure", [
            row.challenge_id,
            time.toISOString(),
            row.actor_id,
          ]);
          const failure = failedAttempt(row.mfa_failures, time);
          await c.query("recordMfaFailure", [
            row.id,
            failure.failures,
            failure.lockedUntil,
            time.toISOString(),
            row.actor_id,
          ]);
          await c.event(row.actor_id, "auth.failure", requestId);
          return null;
        }
        await c.query("acceptMfa", [
          row.id,
          step.toString(),
          time.toISOString(),
          row.actor_id,
        ]);
        await c.query("consumeChallenge", [
          row.challenge_id,
          time.toISOString(),
          row.actor_id,
        ]);
        const accessToken = newToken(),
          refreshToken = newToken();
        const { accessExpiresAt, refreshExpiresAt } = sessionExpiry(time);
        await c.query("createSession", [
          row.id,
          hashToken(refreshToken),
          hashToken(accessToken),
          accessExpiresAt,
          refreshExpiresAt,
          time.toISOString(),
          row.actor_id,
        ]);
        await c.event(row.actor_id, "auth.success", requestId);
        return { accessToken, refreshToken, accessExpiresAt, refreshExpiresAt };
      },
    );
  }
  async refresh(
    token: string,
    requestId: string,
  ): Promise<PlatformTokens | null> {
    if (!tokenFormat.test(token)) return null;
    return this.store.run(
      requestId,
      "platform.auth.refresh",
      async (c, time, system) => {
        const row = (await c.query("lockRefreshSession", [hashToken(token)]))
          .rows[0];
        time = await c.freshTime();
        if (!sessionUsable(row, time, false)) {
          await c.event(row?.actor_id ?? system, "auth.failure", requestId);
          return null;
        }
        await c.setActor(row.actor_id);
        const accessToken = newToken(),
          refreshToken = newToken();
        const { accessExpiresAt, refreshExpiresAt } = sessionExpiry(
          time,
          row.expires_at,
        );
        await c.query("rotateSession", [
          row.session_id,
          hashToken(accessToken),
          hashToken(refreshToken),
          accessExpiresAt,
          time.toISOString(),
          row.actor_id,
        ]);
        return {
          accessToken,
          refreshToken,
          accessExpiresAt,
          refreshExpiresAt,
        };
      },
    );
  }
  async current(token: string): Promise<PlatformPrincipal | null> {
    if (!tokenFormat.test(token)) return null;
    const { randomUUID } = await import("node:crypto");
    return this.store.run(
      randomUUID(),
      "platform.auth.current",
      async (c, time) => {
        const row = (await c.query("findAccessSession", [hashToken(token)]))
          .rows[0];
        time = await c.freshTime();
        return sessionUsable(row, time, true)
          ? {
              adminId: row.id,
              actorId: row.actor_id,
              loginName: row.login_name,
            }
          : null;
      },
    );
  }
  async signOut(token: string, requestId: string): Promise<boolean> {
    if (!tokenFormat.test(token)) return false;
    return this.store.run(
      requestId,
      "platform.auth.signout",
      async (c, time) => {
        const row = (await c.query("lockAccessSession", [hashToken(token)]))
          .rows[0];
        time = await c.freshTime();
        if (!sessionUsable(row, time, true)) return false;
        await c.setActor(row.actor_id);
        await c.query("revokeSession", [
          row.id,
          time.toISOString(),
          row.actor_id,
        ]);
        return true;
      },
    );
  }
}
