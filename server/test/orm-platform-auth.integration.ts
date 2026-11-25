import { PlatformAuth } from "../src/application/platform-auth/platform-auth";
import "reflect-metadata";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as scopeExports from "../src/adapters/persistence/platform-auth/orm-platform-scope";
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
import { OrmPlatformAuth } from "../src/adapters/persistence/platform-auth/orm-platform-auth";
import {
  PlatformAuthActorEntity,
  withPlatformScope,
  getPlatformRepository,
  setPlatformActor,
  setPlatformEventTime,
  recordPlatformAuthEvent,
  consumePlatformRateWindow,
} from "../src/adapters/persistence/platform-auth/orm-platform-scope";
import { PlatformAdminEntity } from "../src/adapters/persistence/orm/platform-admin.entity";
import { PlatformSessionEntity } from "../src/adapters/persistence/orm/platform-session.entity";
import { PlatformMfaChallengeEntity } from "../src/adapters/persistence/orm/platform-mfa-challenge.entity";
import { PlatformAuthRateLimitEntity } from "../src/adapters/persistence/orm/platform-auth-rate-limit.entity";
import { OrmPlatformIpLimiter } from "../src/adapters/persistence/platform-auth/orm-platform-ip-limiter";
import { provisionPlatformAuthRole } from "../src/adapters/persistence/platform-auth/provision-platform-auth-role";

describe("platform ORM authentication with PostgreSQL", () => {
  let db: DataSource,
    q: QueryRunner,
    pool: Pool,
    auth: PlatformAuth,
    orm: DataSource;
  const entities = [
    PlatformAuthActorEntity,
    PlatformAdminEntity,
    PlatformSessionEntity,
    PlatformMfaChallengeEntity,
    PlatformAuthRateLimitEntity,
  ];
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
    orm = new DataSource({
      type: "postgres",
      url: login.toString(),
      entities,
      synchronize: false,
      migrationsRun: false,
      extra: { options: `-c search_path=${schema}` },
    });
    await orm.initialize();
    auth = new PlatformAuth(
      new OrmPlatformAuth(
        { role: "platform", dataSource: orm },
        role,
        () => time,
      ),
      key,
    );
  });
  afterAll(async () => {
    if (orm?.isInitialized) await orm.destroy();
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
    const unsafeDb = new DataSource({
      type: "postgres",
      url: process.env.TEST_DATABASE_URL,
      entities,
      extra: { options: `-c search_path=${schema}` },
    });
    await unsafeDb.initialize();
    const unsafe = new PlatformAuth(
      new OrmPlatformAuth(
        { role: "platform", dataSource: unsafeDb },
        role,
        () => time,
      ),
      key,
    );
    await expect(
      unsafe.begin("platform", "password-for-test", randomUUID()),
    ).rejects.toThrow("Invalid platform role");
    await unsafeDb.destroy();
  });
  it("uses only the restricted actor view and rejects a late extra grant", async () => {
    const system = await orm
      .getRepository(PlatformAuthActorEntity)
      .findOneBy({ kind: "system", systemKey: "system" });
    expect(system?.id).toMatch(/^[1-9][0-9]*$/);
    expect(orm.getMetadata(PlatformAuthActorEntity).tableType).toBe("view");
    await expect(pool.query("SELECT * FROM actor")).rejects.toThrow();
    await q.query(`GRANT SELECT ON customer TO ${role}`);
    try {
      await expect(
        auth.begin("platform", "password-for-test", randomUUID()),
      ).rejects.toThrow("Invalid platform privileges");
    } finally {
      await q.query(`REVOKE SELECT ON customer FROM ${role}`);
    }
  });

  it("rejects a revoked audit function grant before executing work", async () => {
    await q.query(
      `REVOKE EXECUTE ON FUNCTION record_platform_authentication_event(bigint,text,uuid) FROM ${role}`,
    );
    const work = jest.fn(async () => true);
    try {
      await expect(
        withPlatformScope(
          { role: "platform", dataSource: orm },
          role,
          randomUUID(),
          "fixture",
          () => time,
          work,
        ),
      ).rejects.toThrow("Invalid platform privileges");
      expect(work).not.toHaveBeenCalled();
    } finally {
      await q.query(
        `GRANT EXECUTE ON FUNCTION record_platform_authentication_event(bigint,text,uuid) TO ${role}`,
      );
    }
  });

  it("rejects column REFERENCES and same-name security-definer overload grants", async () => {
    await q.query(`GRANT REFERENCES (id) ON platform_admin TO ${role}`);
    try {
      await expect(
        auth.begin("platform", "password-for-test", randomUUID()),
      ).rejects.toThrow("Invalid platform privileges");
    } finally {
      await q.query(`REVOKE REFERENCES (id) ON platform_admin FROM ${role}`);
    }
    await q.query(
      "CREATE FUNCTION record_platform_authentication_event(text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN RETURN; END $$",
    );
    await q.query(
      "REVOKE ALL ON FUNCTION record_platform_authentication_event(text) FROM PUBLIC",
    );
    await q.query(
      `GRANT EXECUTE ON FUNCTION record_platform_authentication_event(text) TO ${role}`,
    );
    try {
      await expect(
        auth.begin("platform", "password-for-test", randomUUID()),
      ).rejects.toThrow("Invalid platform privileges");
    } finally {
      await q.query("DROP FUNCTION record_platform_authentication_event(text)");
    }
  });

  it("clears preexisting session context and emits the intended account lock", async () => {
    const runner = orm.createQueryRunner();
    await runner.connect();
    await runner.query("SELECT set_config('app.tenant_id','999',false)");
    await runner.release();
    const originalLogger = orm.logger;
    orm.setOptions({ logging: ["query"] });
    const spy = jest.spyOn(orm.logger, "logQuery").mockImplementation(() => {});
    try {
      await auth.begin("platform", "invalid-password", randomUUID());
      const queries = spy.mock.calls.map(([sql]) => sql);
      expect(queries.some((sql) => /FOR UPDATE OF p(?:\s|$)/.test(sql))).toBe(
        true,
      );
      const check = orm.createQueryRunner();
      await check.connect();
      try {
        expect(
          (
            await check.query(
              "SELECT current_setting('app.tenant_id',true) AS tenant",
            )
          )[0].tenant || "",
        ).toBe("");
      } finally {
        await check.release();
      }
    } finally {
      spy.mockRestore();
      orm.setOptions({ logging: false });
      orm.logger = originalLogger;
    }
  });

  it("generates the exact challenge and session lock targets", async () => {
    const refresh = hashToken(randomUUID()),
      access = hashToken(randomUUID()),
      challenge = hashToken(randomUUID());
    await q.query(
      "INSERT INTO platform_mfa_challenge(platform_admin_id,challenge_token_hash,expires_at,created_at,created_by) VALUES ($1,$2,$3,$4,$5)",
      [admin, challenge, new Date(time.getTime() + 3600000), time, actor],
    );
    await q.query(
      "INSERT INTO platform_session(platform_admin_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES ($1,$2,$3,$4,$4,$5,$6)",
      [admin, refresh, access, new Date(time.getTime() + 3600000), time, actor],
    );
    const originalLogger = orm.logger;
    orm.setOptions({ logging: ["query"] });
    const spy = jest.spyOn(orm.logger, "logQuery").mockImplementation(() => {});
    try {
      const store = new OrmPlatformAuth(
        { role: "platform", dataSource: orm },
        role,
        () => time,
      );
      await store.run(randomUUID(), "test.locks", async (tx) => {
        await tx.query("lockChallenge", [challenge]);
        await tx.query("lockRefreshSession", [refresh]);
        await tx.query("lockAccessSession", [access]);
        await tx.query("findAccessSession", [access]);
      });
      const queries = spy.mock.calls.map(([sql]) => sql);
      expect(queries.some((sql) => /FOR UPDATE OF ch(?:\s|$)/.test(sql))).toBe(
        true,
      );
      expect(
        queries.filter((sql) => /FOR UPDATE OF admin(?:\s|$)/.test(sql)),
      ).toHaveLength(1);
      expect(
        queries.filter((sql) => /FOR SHARE OF admin(?:\s|$)/.test(sql)),
      ).toHaveLength(3);
      expect(
        queries.filter((sql) => /FOR SHARE OF s(?:\s|$)/.test(sql)),
      ).toHaveLength(1);
      expect(
        queries.filter((sql) => /FOR UPDATE OF s(?:\s|$)/.test(sql)),
      ).toHaveLength(2);
    } finally {
      spy.mockRestore();
      orm.setOptions({ logging: false });
      orm.logger = originalLogger;
    }
  });

  it("rejects repository access outside the active platform scope", async () => {
    expect(() =>
      getPlatformRepository(orm.manager, PlatformAdminEntity),
    ).toThrow("Active platform transaction required");
    let leaked = orm.manager;
    await withPlatformScope(
      { role: "platform", dataSource: orm },
      role,
      randomUUID(),
      "fixture",
      () => time,
      async (manager) => {
        leaked = manager;
        expect(
          await getPlatformRepository(
            manager,
            PlatformAuthActorEntity,
          ).findOneBy({ kind: "system", systemKey: "system" }),
        ).not.toBeNull();
      },
    );
    expect(() => getPlatformRepository(leaked, PlatformAdminEntity)).toThrow(
      "Active platform transaction required",
    );
  });

  it("rejects forged and released managers for each fixed SQL helper", async () => {
    let released = orm.manager;
    await withPlatformScope(
      { role: "platform", dataSource: orm },
      role,
      randomUUID(),
      "fixture",
      () => time,
      async (manager) => {
        released = manager;
      },
    );
    for (const manager of [orm.manager, released]) {
      await expect(setPlatformActor(manager, actor)).rejects.toThrow(
        "Active platform transaction required",
      );
      await expect(setPlatformEventTime(manager, time)).rejects.toThrow(
        "Active platform transaction required",
      );
      await expect(
        recordPlatformAuthEvent(manager, actor, "auth.success", randomUUID()),
      ).rejects.toThrow("Active platform transaction required");
      await expect(
        consumePlatformRateWindow(manager, "a".repeat(64), time, actor),
      ).rejects.toThrow("Active platform transaction required");
    }
    expect(Object.keys(scopeExports).sort()).toEqual(
      [
        "PlatformAuthActorEntity",
        "consumePlatformRateWindow",
        "getPlatformRepository",
        "recordPlatformAuthEvent",
        "setPlatformActor",
        "setPlatformEventTime",
        "withPlatformScope",
      ].sort(),
    );
    for (const file of ["orm-platform-auth.ts", "orm-platform-ip-limiter.ts"]) {
      const source = readFileSync(
        join(__dirname, "../src/adapters/persistence/platform-auth", file),
        "utf8",
      );
      expect(source).not.toMatch(/manager\.query\s*\(/);
    }
  });

  it("shows the TypeORM conflict builder overwrites rather than increments the existing window", () => {
    const sql = orm
      .getRepository(PlatformAuthRateLimitEntity)
      .createQueryBuilder()
      .insert()
      .values({
        sourceSecretHash: "a".repeat(64),
        windowStartedAt: time,
        attempts: 1,
        createdAt: time,
        createdBy: actor,
      })
      .orUpdate(["attempts"], ["source_secret_hash"], {
        overwriteCondition: {
          where: "platform_auth_rate_limit.attempts < :limit",
          parameters: { limit: 31 },
        },
      })
      .getQuery();
    expect(sql).toMatch(/"attempts"\s*=\s*EXCLUDED\."attempts"/i);
    expect(sql).not.toMatch(/LEAST\s*\(/i);
    expect(sql).toMatch(/WHERE/i);
  });

  it("revokes escaped manager capabilities before a blocked commit", async () => {
    const separate = new DataSource({
      type: "postgres",
      url: pool.options.connectionString,
      entities,
      extra: { options: `-c search_path=${schema}` },
    });
    await separate.initialize();
    const runner = separate.createQueryRunner();
    jest.spyOn(separate, "createQueryRunner").mockReturnValue(runner);
    let started!: () => void, finish!: () => void;
    const waiting = new Promise<void>((resolve) => {
        started = resolve;
      }),
      gate = new Promise<void>((resolve) => {
        finish = resolve;
      });
    const commit = runner.commitTransaction.bind(runner);
    jest.spyOn(runner, "commitTransaction").mockImplementation(async () => {
      started();
      await gate;
      await commit();
    });
    let escaped = separate.manager;
    const pending = withPlatformScope(
      { role: "platform", dataSource: separate },
      role,
      randomUUID(),
      "fixture",
      () => time,
      async (manager) => {
        escaped = manager;
        return true;
      },
    );
    await waiting;
    try {
      expect(runner.isTransactionActive).toBe(true);
      expect(() => getPlatformRepository(escaped, PlatformAdminEntity)).toThrow(
        "Active platform transaction required",
      );
      await expect(setPlatformActor(escaped, actor)).rejects.toThrow(
        "Active platform transaction required",
      );
      await expect(setPlatformEventTime(escaped, time)).rejects.toThrow(
        "Active platform transaction required",
      );
      await expect(
        recordPlatformAuthEvent(escaped, actor, "auth.success", randomUUID()),
      ).rejects.toThrow("Active platform transaction required");
      await expect(
        consumePlatformRateWindow(escaped, "a".repeat(64), time, actor),
      ).rejects.toThrow("Active platform transaction required");
    } finally {
      finish();
    }
    expect(await pending).toBe(true);
    await separate.destroy();
  });

  it("fails closed and destroys the source when rollback or release fails", async () => {
    for (const failure of ["rollback", "release"] as const) {
      const separate = new DataSource({
        type: "postgres",
        url: pool.options.connectionString,
        entities,
        extra: { options: `-c search_path=${schema}` },
      });
      await separate.initialize();
      const runner = separate.createQueryRunner();
      const actualRelease = runner.release.bind(runner);
      jest.spyOn(separate, "createQueryRunner").mockReturnValue(runner);
      if (failure === "rollback")
        jest
          .spyOn(runner, "rollbackTransaction")
          .mockRejectedValue(new Error("rollback failed"));
      else
        jest.spyOn(runner, "release").mockImplementation(async () => {
          await actualRelease();
          throw new Error("release failed");
        });
      const scoped = { role: "platform" as const, dataSource: separate };
      await expect(
        withPlatformScope(
          scoped,
          role,
          randomUUID(),
          "fixture",
          () => time,
          async () => {
            if (failure === "rollback") throw new Error("work failed");
            return 1;
          },
        ),
      ).rejects.toThrow();
      expect(separate.isInitialized).toBe(false);
      await expect(
        withPlatformScope(
          scoped,
          role,
          randomUUID(),
          "fixture",
          () => time,
          async () => 1,
        ),
      ).rejects.toThrow();
    }
  });

  it("stops held setup and active work when another runner poisons the source", async () => {
    for (const phase of ["setup", "work"] as const) {
      const separate = new DataSource({
        type: "postgres",
        url: pool.options.connectionString,
        entities,
        extra: { max: 2, options: `-c search_path=${schema}` },
      });
      await separate.initialize();
      const first = separate.createQueryRunner(),
        second = separate.createQueryRunner();
      jest
        .spyOn(separate, "createQueryRunner")
        .mockReturnValueOnce(first)
        .mockReturnValueOnce(second);
      let started!: () => void,
        proceed!: () => void,
        failedRelease!: () => void;
      const held = new Promise<void>((resolve) => {
        started = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        proceed = resolve;
      });
      const releaseFailed = new Promise<void>((resolve) => {
        failedRelease = resolve;
      });
      const query = first.query.bind(first);
      if (phase === "setup")
        jest.spyOn(first, "query").mockImplementation((async (
          ...args: unknown[]
        ) => {
          const result = await Reflect.apply(query, first, args);
          if (
            typeof args[0] === "string" &&
            args[0].startsWith("SELECT set_config('app.actor_id'")
          ) {
            started();
            await gate;
          }
          return result;
        }) as typeof first.query);
      const release = second.release.bind(second);
      jest.spyOn(second, "release").mockImplementation(async () => {
        await release();
        failedRelease();
        throw new Error("release failure");
      });
      const commit = jest.spyOn(first, "commitTransaction");
      let invoked = false,
        denied = false;
      const scoped = { role: "platform" as const, dataSource: separate };
      const firstResult = withPlatformScope(
        scoped,
        role,
        randomUUID(),
        "fixture",
        () => time,
        async (manager) => {
          invoked = true;
          if (phase === "work") {
            started();
            await gate;
            try {
              getPlatformRepository(manager, PlatformAdminEntity);
            } catch {
              denied = true;
            }
          }
          return 1;
        },
      );
      const firstRejected = expect(firstResult).rejects.toThrow();
      await held;
      const secondRejected = expect(
        withPlatformScope(
          scoped,
          role,
          randomUUID(),
          "fixture",
          () => time,
          async () => 2,
        ),
      ).rejects.toThrow();
      await releaseFailed;
      await new Promise((resolve) => setImmediate(resolve));
      proceed();
      await Promise.all([firstRejected, secondRejected]);
      expect(commit).not.toHaveBeenCalled();
      expect(invoked).toBe(phase === "work");
      if (phase === "work") expect(denied).toBe(true);
      if (separate.isInitialized) await separate.destroy();
    }
  });

  it("preserves a confirmed commit when a different runner poisons the source afterward", async () => {
    const separate = new DataSource({
      type: "postgres",
      url: pool.options.connectionString,
      entities,
      extra: { max: 2, options: `-c search_path=${schema}` },
    });
    await separate.initialize();
    const first = separate.createQueryRunner(),
      second = separate.createQueryRunner();
    jest
      .spyOn(separate, "createQueryRunner")
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second);
    let committed!: () => void,
      proceed!: () => void,
      failedRelease!: () => void;
    const done = new Promise<void>((resolve) => {
      committed = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      proceed = resolve;
    });
    const releaseFailed = new Promise<void>((resolve) => {
      failedRelease = resolve;
    });
    const commit = first.commitTransaction.bind(first);
    jest.spyOn(first, "commitTransaction").mockImplementation(async () => {
      await commit();
      committed();
      await gate;
    });
    const release = second.release.bind(second);
    jest.spyOn(second, "release").mockImplementation(async () => {
      await release();
      failedRelease();
      throw new Error("release failure");
    });
    const scoped = { role: "platform" as const, dataSource: separate };
    const firstResult = withPlatformScope(
      scoped,
      role,
      randomUUID(),
      "fixture",
      () => time,
      async () => "committed",
    );
    await done;
    const secondRejected = expect(
      withPlatformScope(
        scoped,
        role,
        randomUUID(),
        "fixture",
        () => time,
        async () => 2,
      ),
    ).rejects.toThrow();
    await releaseFailed;
    await new Promise((resolve) => setImmediate(resolve));
    proceed();
    expect(await firstResult).toBe("committed");
    await secondRejected;
    if (separate.isInitialized) await separate.destroy();
  });

  it("shares bounded, redacted per-address rate limits across instances", async () => {
    let rateTime = new Date("2026-12-01T00:00:00Z");
    const a = new OrmPlatformIpLimiter(
      { role: "platform", dataSource: orm },
      role,
      Buffer.alloc(32, 7),
      () => rateTime,
    );
    const b = new OrmPlatformIpLimiter(
      { role: "platform", dataSource: orm },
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
  it("serializes concurrent refresh and signout requests", async () => {
    time = new Date(time.getTime() + 60000);
    const challenge = await auth.begin(
      "platform",
      "password-for-test",
      randomUUID(),
    );
    const tokens = await auth.verify(
      challenge!,
      totp(secret, BigInt(Math.floor(time.getTime() / 30000))),
      randomUUID(),
    );
    expect(tokens).not.toBeNull();
    const refreshes = await Promise.all([
      auth.refresh(tokens!.refreshToken, randomUUID()),
      auth.refresh(tokens!.refreshToken, randomUUID()),
    ]);
    expect(refreshes.filter(Boolean)).toHaveLength(1);
    const winner = refreshes.find(Boolean)!;
    const signouts = await Promise.all([
      auth.signOut(winner.accessToken, randomUUID()),
      auth.signOut(winner.accessToken, randomUUID()),
    ]);
    expect(signouts.filter(Boolean)).toHaveLength(1);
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
  it("locks admin before session and rejects account deactivation or token rotation while waiting in both adapters", async () => {
    const stores = [
      new OrmPlatformAuth(
        { role: "platform", dataSource: orm },
        role,
        () => time,
      ),
      new PostgresPlatformAuth(pool, role, () => time),
    ];
    for (const store of stores)
      for (const operation of [
        "lockRefreshSession",
        "lockAccessSession",
        "findAccessSession",
      ] as const)
        for (const scenario of ["deactivate", "rotate"] as const) {
          const hash = hashToken(randomUUID());
          await q.query(
            "INSERT INTO platform_session(platform_admin_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES ($1,$2,$3,$4,$4,$5,$6)",
            [
              admin,
              operation === "lockRefreshSession"
                ? hash
                : hashToken(randomUUID()),
              operation !== "lockRefreshSession"
                ? hash
                : hashToken(randomUUID()),
              new Date(time.getTime() + 3600000),
              time,
              actor,
            ],
          );
          await q.startTransaction();
          await q.query(
            "SELECT id FROM platform_admin WHERE id=$1 FOR UPDATE",
            [admin],
          );
          const pending = store.run(
            randomUUID(),
            "platform.auth.test",
            async (tx) => (await tx.query(operation, [hash])).rows[0],
          );
          try {
            let waiting = false;
            for (let i = 0; i < 100 && !waiting; i++) {
              await q.query("SELECT pg_stat_clear_snapshot()");
              waiting = (
                await q.query(
                  "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE usename=$1 AND wait_event_type='Lock') AS waiting",
                  [role],
                )
              )[0].waiting;
              if (!waiting)
                await new Promise((resolve) => setTimeout(resolve, 20));
            }
            expect(waiting).toBe(true);
            if (scenario === "deactivate")
              await q.query(
                "UPDATE platform_admin SET status='inactive',updated_at=$2,updated_by=$3 WHERE id=$1",
                [admin, time, actor],
              );
            else
              await q.query(
                operation === "lockRefreshSession"
                  ? "UPDATE platform_session SET refresh_token_hash=$2,updated_at=$3,updated_by=$4 WHERE refresh_token_hash=$1"
                  : "UPDATE platform_session SET access_token_hash=$2,updated_at=$3,updated_by=$4 WHERE access_token_hash=$1",
                [hash, hashToken(randomUUID()), time, actor],
              );
            await q.commitTransaction();
            const row = await pending;
            if (scenario === "deactivate") expect(row.status).toBe("inactive");
            else expect(row).toBeUndefined();
          } finally {
            if (q.isTransactionActive) await q.rollbackTransaction();
            await q.query(
              "UPDATE platform_admin SET status='active',updated_at=$2,updated_by=$3 WHERE id=$1",
              [admin, time, actor],
            );
          }
        }
  });
  it("serializes factor rotation before verifying a pending challenge in both adapters", async () => {
    const stores = [
      new OrmPlatformAuth(
        { role: "platform", dataSource: orm },
        role,
        () => time,
      ),
      new PostgresPlatformAuth(pool, role, () => time),
    ];
    for (const store of stores) {
      time = new Date(time.getTime() + 60000);
      const service = new PlatformAuth(store, key);
      const challenge = (await service.begin(
        "platform",
        "password-for-test",
        randomUUID(),
      ))!;
      const code = totp(secret, BigInt(Math.floor(time.getTime() / 30000)));
      await q.startTransaction();
      await q.query("SELECT id FROM platform_admin WHERE id=$1 FOR UPDATE", [
        admin,
      ]);
      const pending = service.verify(challenge, code, randomUUID());
      try {
        let waiting = false;
        for (let i = 0; i < 100 && !waiting; i++) {
          await q.query("SELECT pg_stat_clear_snapshot()");
          waiting = (
            await q.query(
              "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE usename=$1 AND wait_event_type='Lock') AS waiting",
              [role],
            )
          )[0].waiting;
          if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
        }
        expect(waiting).toBe(true);
        const rotated = encryptSecret(secret, key);
        await q.query(
          "UPDATE platform_admin SET mfa_secret_ciphertext=$2,mfa_secret_nonce=$3,mfa_secret_tag=$4,mfa_last_step=NULL,mfa_failures=0,mfa_locked_until=NULL,updated_at=$5,updated_by=$6,version=version+1 WHERE id=$1",
          [admin, rotated.ciphertext, rotated.nonce, rotated.tag, time, actor],
        );
        await q.query(
          "UPDATE platform_session SET revoked_at=$2,updated_at=$2,updated_by=$3,version=version+1 WHERE platform_admin_id=$1 AND revoked_at IS NULL",
          [admin, time, actor],
        );
        await q.query(
          "UPDATE platform_mfa_challenge SET consumed_at=$2,updated_at=$2,updated_by=$3,version=version+1 WHERE platform_admin_id=$1 AND consumed_at IS NULL",
          [admin, time, actor],
        );
        await q.commitTransaction();
        expect(await pending).toBeNull();
        expect(await service.verify(challenge, code, randomUUID())).toBeNull();
      } finally {
        if (q.isTransactionActive) await q.rollbackTransaction();
      }
    }
  });
});
