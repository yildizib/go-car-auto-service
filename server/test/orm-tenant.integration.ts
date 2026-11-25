import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { DataSource } from "typeorm";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";
import { LocationEntity } from "../src/adapters/persistence/orm/location.entity";
import { LocationRepository } from "../src/adapters/persistence/orm/location.repository";
import { withOrmTenantTransaction } from "../src/adapters/persistence/orm/tenant-scope";
import {
  ScopedDataSource,
  createRuntimeSources,
  createWorkerSource,
} from "../src/adapters/persistence/orm/runtime-sources";

describe("TypeORM tenant transaction foundation", () => {
  let f: TwoTenantFixture;
  let db: DataSource;
  let source: ScopedDataSource<"tenant">;
  jest.setTimeout(60000);
  beforeAll(async () => {
    f = await createTwoTenantFixture(process.env.TEST_DATABASE_URL!);
    db = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities: [LocationEntity],
      synchronize: false,
      migrationsRun: false,
      extra: { max: 1, options: `-c search_path=${f.schema}` },
    });
    await db.initialize();
    source = { role: "tenant", dataSource: db };
  });
  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
    if (f) await f.cleanup();
  });
  const ctx = (id: string, actor: string) => ({
    tenantId: id,
    actorId: actor,
    requestId: randomUUID(),
  });

  it("limits entity repositories by transaction tenant and blocks guessed IDs", async () => {
    const read = (t: typeof f.a) =>
      withOrmTenantTransaction(source, ctx(t.id, t.actor), async (manager) => {
        const repo = new LocationRepository(manager);
        return {
          locations: await repo.listActive(),
          guessed: await repo.findById(f.b.location),
        };
      });
    const a = await read(f.a);
    expect(a.locations.map((x) => x.id)).toEqual([
      f.a.location,
      f.a.otherLocation,
    ]);
    expect(a.guessed).toBeNull();
    expect((await read(f.b)).locations.map((x) => x.id)).toEqual([
      f.b.location,
      f.b.otherLocation,
    ]);
    expect(await db.getRepository(LocationEntity).find()).toEqual([]);
    expect(() => new LocationRepository(db.manager)).toThrow(
      "active scoped transaction",
    );
    const rogue = db.createQueryRunner();
    await rogue.connect();
    await rogue.startTransaction();
    try {
      expect(() => new LocationRepository(rogue.manager)).toThrow(
        "active scoped transaction",
      );
    } finally {
      await rogue.rollbackTransaction();
      await rogue.release();
    }
    expect(() => new LocationRepository(f.owner.manager)).toThrow(
      "active scoped transaction",
    );
    let leaked!: LocationRepository;
    await withOrmTenantTransaction(
      source,
      ctx(f.a.id, f.a.actor),
      async (manager) => {
        leaked = new LocationRepository(manager);
      },
    );
    expect(() => leaked.listActive()).toThrow("active scoped transaction");
    await expect(
      withOrmTenantTransaction(source, ctx(f.a.id, f.b.actor), async () => 1),
    ).rejects.toThrow();
  });

  it("cleans poisoned session GUCs on the same pooled backend after success and rollback", async () => {
    const poison = db.createQueryRunner();
    await poison.connect();
    const [{ pid }] = await poison.query("SELECT pg_backend_pid() AS pid");
    await poison.query(
      "SELECT set_config('app.tenant_id',$1,false),set_config('app.actor_id',$2,false)",
      [f.b.id, f.b.actor],
    );
    await poison.release();
    const run = (fail: boolean) =>
      withOrmTenantTransaction(
        source,
        ctx(f.a.id, f.a.actor),
        async (manager) => {
          const [{ pid: inside }] = await manager.query(
            "SELECT pg_backend_pid() AS pid",
          );
          expect(inside).toBe(pid);
          expect(
            (await new LocationRepository(manager).listActive()).every(
              (x) => x.tenantId === f.a.id,
            ),
          ).toBe(true);
          if (fail) throw new Error("rollback probe");
        },
      );
    await run(false);
    await expect(run(true)).rejects.toThrow("rollback probe");
    const check = db.createQueryRunner();
    await check.connect();
    expect((await check.query("SELECT pg_backend_pid() AS pid"))[0].pid).toBe(
      pid,
    );
    expect(await check.manager.getRepository(LocationEntity).find()).toEqual(
      [],
    );
    await check.release();
  });

  it("rolls back a repository write and its audit event", async () => {
    const before = await f.owner.query(
      "SELECT count(*)::int AS count FROM audit_event WHERE subject_type='location' AND subject_id=$1",
      [f.a.location],
    );
    await expect(
      withOrmTenantTransaction(
        source,
        {
          ...ctx(f.a.id, f.a.actor),
          write: { locationId: f.a.location, action: "update" },
        },
        async (manager) => {
          const [{ event_time }] = await manager.query(
            "SELECT current_setting('app.event_time') AS event_time",
          );
          await manager.getRepository(LocationEntity).update(
            { id: f.a.location },
            {
              name: "rollback probe",
              updatedBy: f.a.actor,
              updatedAt: new Date(event_time),
            },
          );
          throw new Error("abort transaction");
        },
      ),
    ).rejects.toThrow("abort transaction");
    const after = await f.owner.query("SELECT name FROM location WHERE id=$1", [
      f.a.location,
    ]);
    expect(after[0].name).toBe("primary");
    const events = await f.owner.query(
      "SELECT count(*)::int AS count FROM audit_event WHERE subject_type='location' AND subject_id=$1",
      [f.a.location],
    );
    expect(events[0].count).toBe(before[0].count);
  });

  it("allows simultaneous scoped transactions on separate runners", async () => {
    const concurrent = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities: [LocationEntity],
      extra: { max: 2, options: `-c search_path=${f.schema}` },
    });
    await concurrent.initialize();
    let entered = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const scoped = { role: "tenant" as const, dataSource: concurrent };
    const run = (t: typeof f.a) =>
      withOrmTenantTransaction(scoped, ctx(t.id, t.actor), async (manager) => {
        const locations = await new LocationRepository(manager).listActive();
        entered++;
        if (entered === 2) release();
        await gate;
        return locations.map((x) => x.tenantId);
      });
    try {
      const [a, b] = await Promise.all([run(f.a), run(f.b)]);
      expect(a.every((x) => x === f.a.id)).toBe(true);
      expect(b.every((x) => x === f.b.id)).toBe(true);
    } finally {
      await concurrent.destroy();
    }
  });

  it("cleans session settings after setup and commit failures", async () => {
    for (const phase of ["setup", "commit"] as const) {
      const runner = db.createQueryRunner();
      const originalQuery = runner.query.bind(runner);
      if (phase === "setup") {
        jest
          .spyOn(runner, "query")
          .mockImplementation(async (sql, parameters) => {
            if (sql.includes("tenant_context_member()"))
              throw new Error("setup failure");
            return originalQuery(sql, parameters);
          });
      } else {
        jest
          .spyOn(runner, "commitTransaction")
          .mockRejectedValueOnce(new Error("commit failure"));
      }
      jest.spyOn(db, "createQueryRunner").mockReturnValueOnce(runner);
      await expect(
        withOrmTenantTransaction(source, ctx(f.a.id, f.a.actor), async () => 1),
      ).rejects.toThrow(`${phase} failure`);
      expect(await db.getRepository(LocationEntity).find()).toEqual([]);
    }
  });

  it("disables the source when post-transaction cleanup fails", async () => {
    const isolated = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities: [LocationEntity],
      extra: { max: 1, options: `-c search_path=${f.schema}` },
    });
    await isolated.initialize();
    const scoped = { role: "tenant" as const, dataSource: isolated };
    const runner = isolated.createQueryRunner();
    const originalQuery = runner.query.bind(runner);
    let discards = 0;
    jest.spyOn(runner, "query").mockImplementation(async (sql, params) => {
      if (sql === "DISCARD ALL" && ++discards === 2)
        throw new Error("cleanup failure");
      return originalQuery(sql, params);
    });
    jest.spyOn(isolated, "createQueryRunner").mockReturnValueOnce(runner);
    await expect(
      withOrmTenantTransaction(scoped, ctx(f.a.id, f.a.actor), async () => 1),
    ).rejects.toThrow("cleanup failure");
    expect(isolated.isInitialized).toBe(false);
    await expect(
      withOrmTenantTransaction(scoped, ctx(f.a.id, f.a.actor), async () => 1),
    ).rejects.toThrow("unavailable");
  });

  it("rejects a pending checkout when another runner fails cleanup", async () => {
    const isolated = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities: [LocationEntity],
      extra: { max: 1, options: `-c search_path=${f.schema}` },
    });
    await isolated.initialize();
    const scoped = { role: "tenant" as const, dataSource: isolated };
    const runner = isolated.createQueryRunner();
    const originalQuery = runner.query.bind(runner);
    let discards = 0;
    let mark!: () => void;
    let resume!: () => void;
    const cleanupStarted = new Promise<void>((resolve) => {
      mark = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    jest.spyOn(runner, "query").mockImplementation(async (sql, params) => {
      if (sql === "DISCARD ALL" && ++discards === 2) {
        mark();
        await gate;
        throw new Error("cleanup failure");
      }
      return originalQuery(sql, params);
    });
    jest.spyOn(isolated, "createQueryRunner").mockReturnValueOnce(runner);
    const first = withOrmTenantTransaction(
      scoped,
      ctx(f.a.id, f.a.actor),
      async () => 1,
    );
    const firstFailure = expect(first).rejects.toThrow("cleanup failure");
    await cleanupStarted;
    const callback = jest.fn();
    const pending = withOrmTenantTransaction(
      scoped,
      ctx(f.b.id, f.b.actor),
      callback,
    );
    const pendingFailure = expect(pending).rejects.toThrow("unavailable");
    resume();
    await Promise.all([firstFailure, pendingFailure]);
    expect(callback).not.toHaveBeenCalled();
    expect(isolated.isInitialized).toBe(false);
  });

  it("rejects rollback failures and disables the affected source", async () => {
    const isolated = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities: [LocationEntity],
      extra: { max: 1, options: `-c search_path=${f.schema}` },
    });
    await isolated.initialize();
    const scoped = { role: "tenant" as const, dataSource: isolated };
    const runner = isolated.createQueryRunner();
    jest
      .spyOn(runner, "rollbackTransaction")
      .mockRejectedValueOnce(new Error("rollback failure"));
    jest.spyOn(isolated, "createQueryRunner").mockReturnValueOnce(runner);
    await expect(
      withOrmTenantTransaction(scoped, ctx(f.a.id, f.a.actor), async () => {
        throw new Error("work failed");
      }),
    ).rejects.toThrow();
    expect(isolated.isInitialized).toBe(false);
    await expect(
      withOrmTenantTransaction(scoped, ctx(f.a.id, f.a.actor), async () => 1),
    ).rejects.toThrow("unavailable");
  });

  it("initializes four distinct nonowner runtime roles and rejects owner or reused roles", async () => {
    const suffix = randomBytes(6).toString("hex");
    const names = ["staff", "platform", "worker"].map(
      (x) => `ge013_${x}_${suffix}`,
    );
    const password = (index: number) => `LocalRolePassword${index}12345`;
    const makeUrl = (name: string, pass: string) => {
      const url = new URL(process.env.TEST_DATABASE_URL!);
      url.username = name;
      url.password = pass;
      url.searchParams.set("options", `-c search_path=${f.schema}`);
      return url.toString();
    };
    const tenant = new URL(f.pool.options.connectionString!);
    tenant.searchParams.set("options", `-c search_path=${f.schema}`);
    try {
      const env = {
        ...process.env,
        DATABASE_URL: process.env.TEST_DATABASE_URL!,
        PGOPTIONS: `-c search_path=${f.schema}`,
        TENANT_DB_ROLE: decodeURIComponent(tenant.username),
        TENANT_DB_PASSWORD: decodeURIComponent(tenant.password),
        STAFF_AUTH_DB_ROLE: names[0],
        STAFF_AUTH_DB_PASSWORD: password(0),
        PLATFORM_AUTH_ROLE: names[1],
        PLATFORM_AUTH_PASSWORD: password(1),
        PLATFORM_AUTH_DB_PASSWORD: password(1),
        MEDIA_WORKER_DB_ROLE: names[2],
        MEDIA_WORKER_DB_PASSWORD: password(2),
      };
      for (const script of [
        "staff-auth/provision-staff-role.js",
        "platform-auth/provision-platform-auth-role.js",
        "media/provision-media-worker-role.js",
      ])
        execFileSync(
          process.execPath,
          [`dist/adapters/persistence/${script}`],
          { env, stdio: "pipe" },
        );
      const urls = {
        tenant: tenant.toString(),
        staff: makeUrl(names[0], password(0)),
        platform: makeUrl(names[1], password(1)),
        worker: makeUrl(names[2], password(2)),
      };
      const expected = {
        tenant: decodeURIComponent(tenant.username),
        staff: names[0],
        platform: names[1],
        worker: names[2],
      };
      await expect(
        createRuntimeSources(
          { ...urls, tenant: urls.staff, staff: urls.tenant },
          expected,
        ),
      ).rejects.toThrow("configuration");
      await expect(
        createRuntimeSources(
          { ...urls, platform: makeUrl(names[1], password(0)) },
          expected,
        ),
      ).rejects.toThrow("distinct");
      await f.owner.query(
        `GRANT SELECT ON ${f.schema}.customer TO ${names[0]}`,
      );
      await expect(createRuntimeSources(urls, expected)).rejects.toThrow(
        "Unsafe runtime database",
      );
      await f.owner.query(
        `REVOKE SELECT ON ${f.schema}.customer FROM ${names[0]}`,
      );
      await f.owner.query(
        `GRANT SELECT ON ${f.schema}.platform_admin TO ${expected.tenant}`,
      );
      await expect(createRuntimeSources(urls, expected)).rejects.toThrow(
        "Unsafe runtime database",
      );
      await f.owner.query(
        `REVOKE SELECT ON ${f.schema}.platform_admin FROM ${expected.tenant}`,
      );
      await f.owner.query(
        `GRANT EXECUTE ON FUNCTION ${f.schema}.record_platform_authentication_event(bigint,text,uuid) TO ${expected.tenant}`,
      );
      await expect(createRuntimeSources(urls, expected)).rejects.toThrow(
        "Unsafe runtime database",
      );
      await f.owner.query(
        `REVOKE EXECUTE ON FUNCTION ${f.schema}.record_platform_authentication_event(bigint,text,uuid) FROM ${expected.tenant}`,
      );
      await f.owner.query(
        `GRANT DELETE ON ${f.schema}.auth_session TO ${names[0]}`,
      );
      await expect(createRuntimeSources(urls, expected)).rejects.toThrow(
        "Unsafe runtime database",
      );
      await f.owner.query(
        `REVOKE DELETE ON ${f.schema}.auth_session FROM ${names[0]}`,
      );
      await f.owner.query(`GRANT ${names[1]} TO ${names[0]}`);
      await expect(createRuntimeSources(urls, expected)).rejects.toThrow(
        "Unsafe runtime database role",
      );
      await f.owner.query(`REVOKE ${names[1]} FROM ${names[0]}`);
      await f.owner.query(
        `GRANT UPDATE (platform_admin_id) ON ${f.schema}.platform_session TO ${names[1]}`,
      );
      await expect(createRuntimeSources(urls, expected)).rejects.toThrow(
        "Unsafe runtime database column privileges",
      );
      await f.owner.query(
        `REVOKE UPDATE (platform_admin_id) ON ${f.schema}.platform_session FROM ${names[1]}`,
      );
      await f.owner.query(
        `GRANT UPDATE (expires_at) ON ${f.schema}.platform_mfa_challenge TO ${names[1]}`,
      );
      await expect(createRuntimeSources(urls, expected)).rejects.toThrow(
        "Unsafe runtime database column privileges",
      );
      await f.owner.query(
        `REVOKE UPDATE (expires_at) ON ${f.schema}.platform_mfa_challenge FROM ${names[1]}`,
      );
      await f.owner.query(
        `GRANT UPDATE ON SEQUENCE ${f.schema}.location_id_seq TO ${names[0]}`,
      );
      await expect(createRuntimeSources(urls, expected)).rejects.toThrow(
        "Unsafe runtime database sequence privileges",
      );
      await f.owner.query(
        `REVOKE UPDATE ON SEQUENCE ${f.schema}.location_id_seq FROM ${names[0]}`,
      );
      const sources = await createRuntimeSources(urls, expected);
      expect(
        Object.values(sources).every((x) => x.dataSource.isInitialized),
      ).toBe(true);
      await Promise.all(
        Object.values(sources).map((x) => x.dataSource.destroy()),
      );
      const worker = await createWorkerSource(urls.worker, expected.worker);
      expect(worker.dataSource.isInitialized).toBe(true);
      await worker.dataSource.destroy();
      await expect(createWorkerSource(urls.worker, names[0])).rejects.toThrow(
        "configuration",
      );
      const owner = new URL(process.env.TEST_DATABASE_URL!);
      owner.searchParams.set("options", `-c search_path=${f.schema}`);
      await expect(
        createWorkerSource(
          owner.toString(),
          decodeURIComponent(owner.username),
        ),
      ).rejects.toThrow("Unsafe runtime database role");
    } finally {
      for (const name of names) {
        const found = await f.owner.query(
          "SELECT 1 FROM pg_roles WHERE rolname=$1",
          [name],
        );
        if (found.length) {
          await f.owner.query(`DROP OWNED BY ${name}`);
          await f.owner.query(`DROP ROLE ${name}`);
        }
      }
    }
  });

  it("rejects unassigned write location before work and owner connections", async () => {
    const action = jest.fn();
    await expect(
      withOrmTenantTransaction(
        source,
        {
          ...ctx(f.a.id, f.a.actor),
          write: { locationId: f.a.otherLocation, action: "update" },
        },
        action,
      ),
    ).rejects.toThrow();
    expect(action).not.toHaveBeenCalled();
    const owner = new DataSource({
      type: "postgres",
      url: process.env.TEST_DATABASE_URL,
      entities: [LocationEntity],
      extra: { options: `-c search_path=${f.schema}` },
    });
    await owner.initialize();
    try {
      await expect(
        withOrmTenantTransaction(
          { role: "tenant", dataSource: owner },
          ctx(f.a.id, f.a.actor),
          async () => 1,
        ),
      ).rejects.toThrow("Unsafe tenant database role");
    } finally {
      await owner.destroy();
    }
  });
});
