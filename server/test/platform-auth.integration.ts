import { PlatformAuth } from "../src/application/platform-auth/platform-auth";
import "reflect-metadata";
import { execFileSync } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { DataSource, QueryRunner } from "typeorm";
import {
  encryptSecret,
  hashPassword,
  hashToken,
} from "../src/domain/platform-auth/crypto";
import { totp } from "../src/domain/platform-auth/totp";
import { PostgresPlatformAuth } from "../src/adapters/persistence/platform-auth/platform-auth";
import { PlatformIpLimiter } from "../src/adapters/persistence/platform-auth/platform-ip-limiter";
import { provisionPlatformAuthRole } from "../src/adapters/persistence/platform-auth/provision-platform-auth-role";

describe("platform authentication with PostgreSQL", () => {
  let db: DataSource, q: QueryRunner, pool: Pool, auth: PlatformAuth;
  let time: Date, admin: string, actor: string;
  const suffix = randomBytes(6).toString("hex"),
    schema = `ge105_${suffix}`,
    role = `ge105_role_${suffix}`;
  let roleCreated = false;
  const key = Buffer.alloc(32, 3),
    secret = Buffer.from("12345678901234567890");
  jest.setTimeout(30000);
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url) throw new Error("TEST_DATABASE_URL required");
    db = new DataSource({ type: "postgres", url });
    await db.initialize();
    q = db.createQueryRunner();
    await q.connect();
    await q.query(`CREATE SCHEMA ${schema}`);
    await q.query(`SET search_path TO ${schema}`);
    execFileSync(
      process.execPath,
      [
        "node_modules/typeorm/cli.js",
        "migration:run",
        "-d",
        "dist/adapters/persistence/data-source.js",
      ],
      {
        env: {
          ...process.env,
          DATABASE_URL: url,
          PGOPTIONS: `-c search_path=${schema}`,
        },
        stdio: "pipe",
      },
    );
    const system = (
      await q.query("SELECT id FROM actor WHERE system_key='system'")
    )[0].id;
    time = new Date("2026-12-01T00:00:00Z");
    await q.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.request_id',$2,false),set_config('app.event_time',$3,false),set_config('app.action','fixture',false)",
      [system, randomUUID(), time.toISOString()],
    );
    const encrypted = encryptSecret(secret, key);
    admin = (
      await q.query(
        "INSERT INTO platform_admin(login_name,password_hash,status,mfa_secret_ciphertext,mfa_secret_nonce,mfa_secret_tag,created_at,created_by) VALUES ('platform',$1,'active',$2,$3,$4,$5,$6) RETURNING id",
        [
          await hashPassword("password-for-test"),
          encrypted.ciphertext,
          encrypted.nonce,
          encrypted.tag,
          time.toISOString(),
          system,
        ],
      )
    )[0].id;
    actor = (
      await q.query(
        "INSERT INTO actor(kind,platform_admin_id,created_at) VALUES ('platform_admin',$1,$2) RETURNING id",
        [admin, time.toISOString()],
      )
    )[0].id;
    const ownerUrl = new URL(url);
    ownerUrl.searchParams.set("options", `-c search_path=${schema}`);
    await provisionPlatformAuthRole(
      ownerUrl.toString(),
      role,
      "TestOnlyPassword1234",
      "other_tenant_role",
      "DistinctTenantPassword9876",
      "other_staff_role",
      "DistinctStaffPassword9876",
    );
    roleCreated = true;
    await provisionPlatformAuthRole(
      ownerUrl.toString(),
      role,
      "TestOnlyPassword1234",
      "other_tenant_role",
      "DistinctTenantPassword9876",
      "other_staff_role",
      "DistinctStaffPassword9876",
    );
    const login = new URL(url);
    login.username = role;
    login.password = "TestOnlyPassword1234";
    pool = new Pool({
      connectionString: login.toString(),
      options: `-c search_path=${schema}`,
    });
    auth = new PlatformAuth(
      new PostgresPlatformAuth(pool, role, () => time),
      key,
    );
  });
  afterAll(async () => {
    if (pool) await pool.end();
    if (q) {
      if (roleCreated) await q.query(`DROP OWNED BY ${role}`);
      await q.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      if (roleCreated) await q.query(`DROP ROLE ${role}`);
      await q.release();
    }
    if (db?.isInitialized) await db.destroy();
  });
  it("requires a distinct least-privilege platform role", async () => {
    await expect(pool.query("SELECT * FROM customer")).rejects.toThrow();
    await expect(pool.query("SELECT * FROM app_user")).rejects.toThrow();
    await expect(pool.query("SELECT * FROM actor")).rejects.toThrow();
    await expect(
      pool.query("UPDATE platform_session SET platform_admin_id=1"),
    ).rejects.toThrow();
    await expect(
      pool.query(
        "UPDATE platform_mfa_challenge SET expires_at=now() + interval '1 day'",
      ),
    ).rejects.toThrow();
    await expect(
      pool.query("UPDATE platform_mfa_challenge SET platform_admin_id=1"),
    ).rejects.toThrow();
    await expect(
      provisionPlatformAuthRole(
        process.env.TEST_DATABASE_URL!,
        role,
        "TestOnlyPassword1234",
        role,
        "DistinctTenantPassword9876",
        "other_staff_role",
        "DistinctStaffPassword9876",
      ),
    ).rejects.toThrow();
    await expect(
      provisionPlatformAuthRole(
        process.env.TEST_DATABASE_URL!,
        role,
        "TestOnlyPassword1234",
        "other_tenant_role",
        "TestOnlyPassword1234",
        "other_staff_role",
        "DistinctStaffPassword9876",
      ),
    ).rejects.toThrow();
    const unsafePool = new Pool({
      connectionString: process.env.TEST_DATABASE_URL,
      options: `-c search_path=${schema}`,
    });
    const unsafe = new PlatformAuth(
      new PostgresPlatformAuth(unsafePool, role, () => time),
      key,
    );
    await expect(
      unsafe.begin("platform", "password-for-test", randomUUID()),
    ).rejects.toThrow("Invalid platform auth role");
    await unsafePool.end();
  });
  it("shares bounded, redacted per-address rate limits across instances", async () => {
    let rateTime = new Date("2026-12-01T00:00:00Z");
    const a = new PlatformIpLimiter(
      pool,
      role,
      Buffer.alloc(32, 7),
      () => rateTime,
    );
    const b = new PlatformIpLimiter(
      pool,
      role,
      Buffer.alloc(32, 7),
      () => rateTime,
    );
    const results = await Promise.all(
      Array.from({ length: 35 }, (_, i) =>
        (i % 2 ? a : b).consume("198.51.100.1", randomUUID()),
      ),
    );
    expect(results.filter(Boolean)).toHaveLength(30);
    const countBefore = (
      await q.query(
        "SELECT count(*)::int AS n FROM audit_event WHERE subject_type='platform_auth_rate_limit'",
      )
    )[0].n;
    expect(countBefore).toBe(31);
    for (let i = 0; i < 50; i++)
      expect(await a.consume("198.51.100.1", randomUUID())).toBe(false);
    expect(
      (
        await q.query(
          "SELECT count(*)::int AS n FROM audit_event WHERE subject_type='platform_auth_rate_limit'",
        )
      )[0].n,
    ).toBe(countBefore);
    expect(await a.consume("198.51.100.2", randomUUID())).toBe(true);
    expect(
      (
        await q.query(
          "SELECT after_data FROM audit_event WHERE subject_type='platform_auth_rate_limit' LIMIT 1",
        )
      )[0].after_data,
    ).not.toHaveProperty("source_secret_hash");
    rateTime = new Date(rateTime.getTime() + 3 * 60000);
    expect(await b.consume("198.51.100.1", randomUUID())).toBe(true);
    expect(
      (
        await q.query("SELECT count(*)::int AS n FROM platform_auth_rate_limit")
      )[0].n,
    ).toBe(1);
  });
  it("audits failures and locks password guesses", async () => {
    for (let i = 0; i < 5; i++)
      expect(await auth.begin("platform", "wrong", randomUUID())).toBeNull();
    expect(
      await auth.begin("platform", "password-for-test", randomUUID()),
    ).toBeNull();
    time = new Date(time.getTime() + 11 * 60000);
  });
  it("requires MFA, prevents replay, rotates and revokes separate tokens", async () => {
    const challenge = await auth.begin(
      "platform",
      "password-for-test",
      randomUUID(),
    );
    expect(challenge).not.toBeNull();
    const step = BigInt(Math.floor(time.getTime() / 30000));
    const tokens = await auth.verify(
      challenge!,
      totp(secret, step),
      randomUUID(),
    );
    expect(tokens).not.toBeNull();
    expect(tokens!.accessToken).not.toBe(tokens!.refreshToken);
    expect(await auth.current(tokens!.refreshToken)).toBeNull();
    expect((await auth.current(tokens!.accessToken))?.adminId).toBe(admin);
    expect(
      await auth.verify(challenge!, totp(secret, step), randomUUID()),
    ).toBeNull();
    const second = await auth.begin(
      "platform",
      "password-for-test",
      randomUUID(),
    );
    expect(
      await auth.verify(second!, totp(secret, step), randomUUID()),
    ).toBeNull();
    const rotated = await auth.refresh(tokens!.refreshToken, randomUUID());
    expect(rotated).not.toBeNull();
    expect(await auth.refresh(tokens!.refreshToken, randomUUID())).toBeNull();
    expect(await auth.current(tokens!.accessToken)).toBeNull();
    expect(await auth.signOut(rotated!.accessToken, randomUUID())).toBe(true);
    expect(await auth.current(rotated!.accessToken)).toBeNull();
    expect(await auth.refresh(rotated!.refreshToken, randomUUID())).toBeNull();
    const events = await q.query(
      "SELECT action,before_data,after_data FROM audit_event WHERE created_by=$1 ORDER BY id",
      [actor],
    );
    expect(
      events.some((e: { action: string }) => e.action === "auth.success"),
    ).toBe(true);
    expect(
      events.some((e: { action: string }) => e.action === "auth.failure"),
    ).toBe(true);
    expect(JSON.stringify(events)).not.toContain("password-for-test");
    expect(JSON.stringify(events)).not.toContain(tokens!.refreshToken);
  });
  it("redacts password, MFA, token and IP fingerprint material from audit", async () => {
    const challenge = (await auth.begin(
      "platform",
      "password-for-test",
      randomUUID(),
    ))!;
    const fields = await q.query(
      "SELECT before_data,after_data FROM audit_event WHERE subject_type IN ('platform_admin','platform_session','platform_mfa_challenge','platform_auth_rate_limit')",
    );
    const serialized = JSON.stringify(fields);
    const passHash = (
      await q.query("SELECT password_hash FROM platform_admin WHERE id=$1", [
        admin,
      ])
    )[0].password_hash as string;
    const fingerprint = createHmac("sha256", Buffer.alloc(32, 7))
      .update("198.51.100.1")
      .digest("hex");
    for (const value of [
      "password_hash",
      "mfa_secret_ciphertext",
      "mfa_secret_nonce",
      "mfa_secret_tag",
      "challenge_token_hash",
      "refresh_token_hash",
      "access_token_hash",
      "source_secret_hash",
      passHash,
      hashToken(challenge),
      fingerprint,
      secret.toString("base64"),
    ])
      expect(serialized).not.toContain(value);
  });
  it("denies a tenant-only account on the platform path", async () => {
    await q.query(
      "INSERT INTO app_user(login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ('tenant-only',$1,false,'active',$2,(SELECT id FROM actor WHERE system_key='system'))",
      [await hashPassword("tenant-password"), time.toISOString()],
    );
    expect(
      await auth.begin("tenant-only", "tenant-password", randomUUID()),
    ).toBeNull();
  });
  it("limits OTP guesses and expires challenges", async () => {
    time = new Date(time.getTime() + 60000);
    await q.query(
      "UPDATE platform_admin SET mfa_failures=0,mfa_locked_until=NULL,updated_at=$2,updated_by=$3 WHERE id=$1",
      [admin, time.toISOString(), actor],
    );
    const challenges: string[] = [];
    for (let i = 0; i < 5; i++)
      challenges.push(
        (await auth.begin("platform", "password-for-test", randomUUID()))!,
      );
    const good = totp(secret, BigInt(Math.floor(time.getTime() / 30000)));
    const wrong = good === "000000" ? "000001" : "000000";
    for (const challenge of challenges)
      expect(await auth.verify(challenge, wrong, randomUUID())).toBeNull();
    expect(await auth.verify(challenges[0], good, randomUUID())).toBeNull();
    expect(
      await auth.begin("platform", "password-for-test", randomUUID()),
    ).toBeNull();
    time = new Date(time.getTime() + 11 * 60000);
    const expired = (await auth.begin(
      "platform",
      "password-for-test",
      randomUUID(),
    ))!;
    time = new Date(time.getTime() + 6 * 60000);
    expect(
      await auth.verify(
        expired,
        totp(secret, BigInt(Math.floor(time.getTime() / 30000))),
        randomUUID(),
      ),
    ).toBeNull();
  });
  it("allows only one simultaneous verification of the same TOTP step", async () => {
    time = new Date(time.getTime() + 60000);
    const first = (await auth.begin(
      "platform",
      "password-for-test",
      randomUUID(),
    ))!;
    const second = (await auth.begin(
      "platform",
      "password-for-test",
      randomUUID(),
    ))!;
    const code = totp(secret, BigInt(Math.floor(time.getTime() / 30000)));
    const results = await Promise.all([
      auth.verify(first, code, randomUUID()),
      auth.verify(second, code, randomUUID()),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const tokens = results.find(Boolean)!;
    time = new Date(time.getTime() + 16 * 60000);
    expect(await auth.current(tokens.accessToken)).toBeNull();
    expect(
      await auth.refresh(tokens.refreshToken, randomUUID()),
    ).not.toBeNull();
  });
  it("rolls back MFA verification when security audit cannot be recorded", async () => {
    time = new Date(time.getTime() + 60000);
    const challenge = (await auth.begin(
      "platform",
      "password-for-test",
      randomUUID(),
    ))!;
    const code = totp(secret, BigInt(Math.floor(time.getTime() / 30000)));
    await q.query(
      `REVOKE EXECUTE ON FUNCTION record_platform_authentication_event(bigint,text,uuid) FROM ${role}`,
    );
    try {
      await expect(
        auth.verify(challenge, code, randomUUID()),
      ).rejects.toThrow();
    } finally {
      await q.query(
        `GRANT EXECUTE ON FUNCTION record_platform_authentication_event(bigint,text,uuid) TO ${role}`,
      );
    }
    expect(await auth.verify(challenge, code, randomUUID())).not.toBeNull();
  });
  it("rechecks challenge and refresh expiry after waiting for row locks", async () => {
    const waitForBlocked = async () => {
      for (let i = 0; i < 100; i++) {
        await q.query("SELECT pg_stat_clear_snapshot()");
        const waiting = (
          await q.query(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename=$1 AND wait_event_type='Lock'",
            [role],
          )
        )[0].n as number;
        if (waiting > 0) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error("Timed out waiting for the lock");
    };
    time = new Date(time.getTime() + 11 * 60000);
    const challenge = (await auth.begin(
      "platform",
      "password-for-test",
      randomUUID(),
    ))!;
    const code = totp(secret, BigInt(Math.floor(time.getTime() / 30000)));
    await q.startTransaction();
    const locked = await q.query(
      "SELECT id FROM platform_admin WHERE id=$1 FOR UPDATE",
      [admin],
    );
    expect(locked).toHaveLength(1);
    const pending = auth.verify(challenge, code, randomUUID());
    try {
      await waitForBlocked();
      time = new Date(time.getTime() + 6 * 60000);
      await q.commitTransaction();
      expect(await pending).toBeNull();
    } finally {
      if (q.isTransactionActive) await q.rollbackTransaction();
    }
    time = new Date(time.getTime() + 60000);
    const next = (await auth.begin(
      "platform",
      "password-for-test",
      randomUUID(),
    ))!;
    const tokens = (await auth.verify(
      next,
      totp(secret, BigInt(Math.floor(time.getTime() / 30000))),
      randomUUID(),
    ))!;
    await q.startTransaction();
    await q.query(
      "SELECT id FROM platform_session WHERE refresh_token_hash=$1 FOR UPDATE",
      [hashToken(tokens.refreshToken)],
    );
    const renewal = auth.refresh(tokens.refreshToken, randomUUID());
    try {
      await waitForBlocked();
      time = new Date(new Date(tokens.refreshExpiresAt).getTime() + 1000);
      await q.commitTransaction();
      expect(await renewal).toBeNull();
    } finally {
      if (q.isTransactionActive) await q.rollbackTransaction();
    }
  });
});
