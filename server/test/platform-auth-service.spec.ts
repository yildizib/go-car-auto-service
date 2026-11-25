import { PlatformAuth } from "../src/application/platform-auth/platform-auth";
import {
  PlatformOperation,
  PlatformRow,
  PlatformTransaction,
  PlatformTransactionPort,
} from "../src/ports/platform-auth/platform-auth";
import {
  encryptSecret,
  hashPassword,
} from "../src/domain/platform-auth/crypto";
import { totp } from "../src/domain/platform-auth/totp";

it("executes authentication decisions within a transaction port", async () => {
  const time = new Date("2026-01-01T00:00:00Z"),
    key = Buffer.alloc(32, 1),
    secret = Buffer.alloc(20, 2);
  const encrypted = encryptSecret(secret, key);
  const row = {
    id: "1",
    actor_id: "2",
    login_name: "admin",
    password_hash: await hashPassword("password"),
    status: "active",
    mfa_secret_ciphertext: encrypted.ciphertext,
    mfa_secret_nonce: encrypted.nonce,
    mfa_secret_tag: encrypted.tag,
    mfa_last_step: null,
    mfa_failures: 0,
    password_failures: 0,
    mfa_locked_until: null,
    password_locked_until: null,
    challenge_id: "3",
    challenge_expires: new Date(time.getTime() + 10000),
    consumed_at: null,
    failed_attempts: 0,
    session_id: "4",
    expires_at: new Date(time.getTime() + 10000),
    access_expires_at: new Date(time.getTime() + 10000),
    revoked_at: null,
  } satisfies PlatformRow;
  let denied = false;
  const query = jest.fn(async (operation: PlatformOperation) => ({
    rows:
      operation.startsWith("lock") || operation === "findAccessSession"
        ? denied
          ? []
          : [row]
        : [],
  }));
  const tx: PlatformTransaction = {
    query: query as PlatformTransaction["query"],
    freshTime: async () => time,
    setActor: jest.fn(),
    event: jest.fn(),
  };
  const port: PlatformTransactionPort = {
    run: async (_id, _action, body) => body(tx, time, "system"),
  };
  const auth = new PlatformAuth(port, key);
  expect(await auth.begin("admin", "password", "request")).toHaveLength(43);
  expect(await auth.begin("admin", "wrong", "request")).toBeNull();
  const token = "a".repeat(43);
  expect(
    await auth.verify(
      token,
      totp(secret, BigInt(Math.floor(time.getTime() / 30000))),
      "request",
    ),
  ).not.toBeNull();
  expect(await auth.verify(token, "999999", "request")).toBeNull();
  expect(await auth.refresh(token, "request")).not.toBeNull();
  expect((await auth.current(token))?.loginName).toBe("admin");
  expect(await auth.signOut(token, "request")).toBe(true);
  const commitFailure: PlatformTransactionPort = {
    run: async (_id, _action, body) => {
      await body(tx, time, "system");
      throw new Error("commit failed");
    },
  };
  await expect(
    new PlatformAuth(commitFailure, key).refresh(token, "request"),
  ).rejects.toThrow("commit failed");
  const failAudit: PlatformTransaction = {
    ...tx,
    event: async () => {
      throw new Error("audit failed");
    },
  };
  const auditFailure: PlatformTransactionPort = {
    run: async (_id, _action, body) => body(failAudit, time, "system"),
  };
  await expect(
    new PlatformAuth(auditFailure, key).verify(
      token,
      totp(secret, BigInt(Math.floor(time.getTime() / 30000))),
      "request",
    ),
  ).rejects.toThrow("audit failed");
  denied = true;
  expect(await auth.verify(token, "123456", "request")).toBeNull();
  expect(await auth.refresh(token, "request")).toBeNull();
  expect(await auth.current(token)).toBeNull();
  expect(await auth.signOut(token, "request")).toBe(false);
  expect(await auth.verify("bad", "bad", "request")).toBeNull();
});
