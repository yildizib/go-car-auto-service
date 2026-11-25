import * as crypto from "../src/domain/staff-auth/password";
import { StaffAuthService } from "../src/application/staff-auth/service";
import {
  StaffAuthAudit,
  StaffAuthStore,
  StaffAuthTransaction,
  StaffSession,
  StaffUser,
} from "../src/ports/staff-auth/store";

jest.setTimeout(30000);
describe("staff password and tokens", () => {
  it("uses salted scrypt and rejects invalid or altered encodings", async () => {
    const first = await crypto.hashPassword("Strong password 123");
    const second = await crypto.hashPassword("Strong password 123");
    expect(first).not.toBe(second);
    expect(await crypto.verifyPassword("Strong password 123", first)).toBe(
      true,
    );
    expect(await crypto.verifyPassword("wrong password", first)).toBe(false);
    for (const bad of [
      "",
      "scrypt$1$8$1$aaaa$bbbb",
      first.replace("scrypt$131072", "scrypt$2"),
      first.replace(/.$/, "!"),
    ])
      expect(await crypto.verifyPassword("Strong password 123", bad)).toBe(
        false,
      );
    expect(await crypto.verifyPassword("short", first)).toBe(false);
    await expect(crypto.hashPassword("short")).rejects.toThrow();
    expect(crypto.validatePassword("x".repeat(257))).toBe(false);
  });
  it("generates independent canonical opaque tokens", () => {
    const a = crypto.newSessionToken(),
      b = crypto.newSessionToken();
    expect(a).not.toBe(b);
    expect(crypto.tokenHash(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(crypto.tokenHash("x")).toBeNull();
    expect(crypto.tokenHash("!".repeat(43))).toBeNull();
  });
});

describe("staff auth application", () => {
  const user: StaffUser = {
    id: "1",
    actorId: "2",
    loginName: "user",
    passwordHash: "hash",
    status: "active",
    mustChangePassword: false,
    tempPasswordExpiresAt: null,
  };
  let tx: jest.Mocked<StaffAuthTransaction>;
  let audit: jest.Mocked<StaffAuthAudit>;
  let service: StaffAuthService;
  let session: StaffSession;
  beforeEach(() => {
    jest.spyOn(crypto, "verifyPassword").mockResolvedValue(true);
    jest.spyOn(crypto, "hashPassword").mockResolvedValue("new-hash");
    jest.spyOn(crypto, "newSessionToken").mockReturnValue("A".repeat(43));
    jest
      .spyOn(crypto, "tokenHash")
      .mockImplementation((token) => (token === "bad" ? null : "hash"));
    session = {
      id: "4",
      user: { ...user },
      expiresAt: new Date(Date.now() + 60000),
      accessExpiresAt: new Date(Date.now() + 60000),
      revokedAt: null,
    };
    tx = {
      userByLogin: jest.fn().mockResolvedValue({ ...user }),
      sessionByHash: jest.fn().mockImplementation(async () => session),
      context: jest.fn().mockResolvedValue(undefined),
      recordAuthentication: jest.fn().mockResolvedValue(undefined),
      createSession: jest.fn().mockResolvedValue(undefined),
      rotateSession: jest.fn().mockResolvedValue(undefined),
      changePassword: jest.fn().mockResolvedValue(undefined),
      revokeOtherSessions: jest.fn().mockResolvedValue(undefined),
      revokeSession: jest.fn().mockResolvedValue(undefined),
    };
    const store: StaffAuthStore = { transaction: async (work) => work(tx) };
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    service = new StaffAuthService(store, audit);
  });
  afterEach(() => jest.restoreAllMocks());
  it("creates distinct token fields and records success in the transaction", async () => {
    expect(
      await service.signIn("user", "password123", "request"),
    ).toMatchObject({ userId: "1", mustChangePassword: false });
    expect(tx.context).toHaveBeenCalledWith(
      "2",
      "request",
      "auth.session.create",
      expect.any(Date),
    );
    expect(tx.createSession).toHaveBeenCalledTimes(1);
    expect(tx.recordAuthentication).toHaveBeenCalledWith("2", "request");
    expect(audit.record).not.toHaveBeenCalled();
  });
  it("rejects malformed input and records unknown, incorrect, inactive and expired credentials", async () => {
    await expect(service.signIn("", "password123", "r")).rejects.toMatchObject({
      kind: "invalid",
    });
    await expect(
      service.signIn("x".repeat(129), "password123", "r"),
    ).rejects.toMatchObject({ kind: "invalid" });
    await expect(service.signIn("user", "short", "r")).rejects.toMatchObject({
      kind: "invalid",
    });
    tx.userByLogin.mockResolvedValueOnce(null);
    await expect(
      service.signIn("missing", "password123", "r"),
    ).rejects.toMatchObject({ kind: "invalid" });
    expect(audit.record).toHaveBeenCalledWith("auth.failure", null, "r");
    (crypto.verifyPassword as jest.Mock).mockResolvedValueOnce(false);
    await expect(
      service.signIn("user", "password123", "r"),
    ).rejects.toMatchObject({ kind: "invalid" });
    tx.userByLogin.mockResolvedValueOnce({ ...user, status: "inactive" });
    await expect(
      service.signIn("user", "password123", "r"),
    ).rejects.toMatchObject({ kind: "invalid" });
    tx.userByLogin.mockResolvedValueOnce({
      ...user,
      mustChangePassword: true,
      tempPasswordExpiresAt: null,
    });
    await expect(
      service.signIn("user", "password123", "r"),
    ).rejects.toMatchObject({ kind: "expired" });
    expect(audit.record).toHaveBeenLastCalledWith("auth.failure", "2", "r");
    tx.userByLogin.mockResolvedValueOnce({
      ...user,
      mustChangePassword: true,
      tempPasswordExpiresAt: new Date(0),
    });
    await expect(
      service.signIn("user", "password123", "r"),
    ).rejects.toMatchObject({ kind: "expired" });
  });
  it("does not return a token when audit insertion fails", async () => {
    tx.recordAuthentication.mockRejectedValueOnce(
      new Error("audit unavailable"),
    );
    await expect(service.signIn("user", "password123", "r")).rejects.toThrow(
      "audit unavailable",
    );
  });
  it("enforces session, account, expiry and forced-change states", async () => {
    await expect(service.current("bad")).rejects.toMatchObject({
      kind: "invalid",
    });
    tx.sessionByHash.mockResolvedValueOnce(null);
    await expect(service.current("a")).rejects.toMatchObject({
      kind: "invalid",
    });
    session.revokedAt = new Date();
    await expect(service.current("a")).rejects.toMatchObject({
      kind: "invalid",
    });
    session.revokedAt = null;
    session.expiresAt = new Date(0);
    await expect(service.current("a")).rejects.toMatchObject({
      kind: "invalid",
    });
    session.expiresAt = new Date(Date.now() + 60000);
    session.user.status = "inactive";
    await expect(service.current("a")).rejects.toMatchObject({
      kind: "invalid",
    });
    session.user.status = "active";
    session.accessExpiresAt = null;
    await expect(service.current("a")).rejects.toMatchObject({
      kind: "invalid",
    });
    session.accessExpiresAt = new Date(0);
    await expect(service.current("a")).rejects.toMatchObject({
      kind: "invalid",
    });
    session.accessExpiresAt = new Date(Date.now() + 60000);
    session.user.mustChangePassword = true;
    session.user.tempPasswordExpiresAt = new Date(0);
    await expect(service.current("a", false)).rejects.toMatchObject({
      kind: "expired",
    });
    session.user.tempPasswordExpiresAt = new Date(Date.now() + 60000);
    await expect(service.current("a")).rejects.toMatchObject({
      kind: "change_required",
    });
    await expect(service.current("a", false)).resolves.toEqual({
      userId: "1",
      mustChangePassword: true,
    });
  });
  it("rotates refresh credentials and rejects stale or expired temporary sessions", async () => {
    await expect(service.refresh("bad", "r")).rejects.toMatchObject({
      kind: "invalid",
    });
    session.user.mustChangePassword = true;
    session.user.tempPasswordExpiresAt = new Date(0);
    await expect(service.refresh("r", "r")).rejects.toMatchObject({
      kind: "expired",
    });
    session.user.tempPasswordExpiresAt = new Date(Date.now() + 60000);
    expect((await service.refresh("r", "r")).mustChangePassword).toBe(true);
    expect(tx.sessionByHash).toHaveBeenLastCalledWith("refresh", "hash");
    expect(tx.rotateSession).toHaveBeenCalledTimes(1);
  });
  it("changes initial passwords, revokes old sessions, and rejects invalid transitions", async () => {
    await expect(
      service.changePassword("a", "short", "r"),
    ).rejects.toMatchObject({ kind: "invalid" });
    await expect(
      service.changePassword("bad", "password123", "r"),
    ).rejects.toMatchObject({ kind: "invalid" });
    session.user.mustChangePassword = true;
    session.user.tempPasswordExpiresAt = new Date(0);
    await expect(
      service.changePassword("a", "password123", "r"),
    ).rejects.toMatchObject({ kind: "expired" });
    session.user.tempPasswordExpiresAt = new Date(Date.now() + 60000);
    session.accessExpiresAt = null;
    await expect(
      service.changePassword("a", "password123", "r"),
    ).rejects.toMatchObject({ kind: "invalid" });
    session.accessExpiresAt = new Date(0);
    await expect(
      service.changePassword("a", "password123", "r"),
    ).rejects.toMatchObject({ kind: "invalid" });
    session.accessExpiresAt = new Date(Date.now() + 60000);
    session.user.mustChangePassword = false;
    await expect(
      service.changePassword("a", "password123", "r"),
    ).rejects.toMatchObject({ kind: "invalid" });
    session.user.mustChangePassword = true;
    expect(
      (await service.changePassword("a", "password123", "r"))
        .mustChangePassword,
    ).toBe(false);
    expect(tx.changePassword).toHaveBeenCalled();
    expect(tx.revokeOtherSessions).toHaveBeenCalled();
    expect(tx.rotateSession).toHaveBeenCalled();
  });
  it("requires a live access credential to sign out", async () => {
    await expect(service.signOut("bad", "r")).rejects.toMatchObject({
      kind: "invalid",
    });
    session.accessExpiresAt = null;
    await expect(service.signOut("a", "r")).rejects.toMatchObject({
      kind: "invalid",
    });
    session.accessExpiresAt = new Date(0);
    await expect(service.signOut("a", "r")).rejects.toMatchObject({
      kind: "invalid",
    });
    session.accessExpiresAt = new Date(Date.now() + 60000);
    await service.signOut("a", "r");
    expect(tx.revokeSession).toHaveBeenCalled();
  });
});
