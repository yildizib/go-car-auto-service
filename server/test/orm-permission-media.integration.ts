import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { DataSource } from "typeorm";
import {
  isSourcePoisoned,
  poisonSource,
} from "../src/adapters/persistence/orm/source-health";
import { MediaReconciler } from "../src/application/media/media-service";
import { MediaAssetEntity } from "../src/adapters/persistence/orm/work-media.entity";
import { TenantRoleEntity } from "../src/adapters/persistence/orm/tenant-role.entity";
import { RolePermissionEntity } from "../src/adapters/persistence/orm/role-permission.entity";
import { MembershipRoleEntity } from "../src/adapters/persistence/orm/membership-role.entity";
import { MembershipLocationEntity } from "../src/adapters/persistence/orm/membership-location.entity";
import {
  withOrmTenantTransaction,
  getVerifiedRepository,
} from "../src/adapters/persistence/orm/tenant-scope";
import {
  hasOrmPermission,
  setOrmGrant,
} from "../src/adapters/persistence/permissions/orm-permission-repository";
import { OrmMediaCatalog } from "../src/adapters/persistence/media/orm-media-catalog";
import { OrmMediaWorker } from "../src/adapters/persistence/media/orm-media-worker";
import {
  lockMediaKey,
  mediaWriteAuthorization,
  withMediaTenantTransaction,
} from "../src/adapters/persistence/media/orm-media-scope";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

const entities = [
  MediaAssetEntity,
  TenantRoleEntity,
  RolePermissionEntity,
  MembershipRoleEntity,
  MembershipLocationEntity,
];
describe("ORM tenant permissions and media", () => {
  let f: TwoTenantFixture;
  let tenantDb: DataSource;
  let workerDb: DataSource;
  let workerRole: string;
  let tenantApp: string;
  jest.setTimeout(60000);
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url) throw new Error("TEST_DATABASE_URL required");
    f = await createTwoTenantFixture(url);
    tenantApp = `ge020_tenant_${randomBytes(6).toString("hex")}`;
    tenantDb = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities,
      synchronize: false,
      extra: {
        options: `-c search_path=${f.schema}`,
        application_name: tenantApp,
      },
    });
    await tenantDb.initialize();
    workerRole = `ge020_worker_${randomBytes(6).toString("hex")}`;
    execFileSync(
      process.execPath,
      ["dist/adapters/persistence/media/provision-media-worker-role.js"],
      {
        env: {
          ...process.env,
          DATABASE_URL: url,
          PGOPTIONS: `-c search_path=${f.schema}`,
          MEDIA_WORKER_DB_ROLE: workerRole,
          MEDIA_WORKER_DB_PASSWORD: "TestWorkerPassword1234",
          TENANT_DB_PASSWORD: "TestTenantPassword1234",
          STAFF_AUTH_DB_PASSWORD: "TestStaffPassword12345",
          PLATFORM_AUTH_DB_PASSWORD: "TestPlatformPassword123",
        },
        stdio: "pipe",
      },
    );
    await f.owner.query(
      `ALTER ROLE ${workerRole} SET default_transaction_isolation='repeatable read'`,
    );
    const workerUrl = new URL(url);
    workerUrl.username = workerRole;
    workerUrl.password = "TestWorkerPassword1234";
    workerDb = new DataSource({
      type: "postgres",
      url: workerUrl.toString(),
      synchronize: false,
      extra: {
        options: `-c search_path=${f.schema}`,
        application_name: workerRole,
      },
    });
    await workerDb.initialize();
  });
  afterAll(async () => {
    if (workerDb?.isInitialized) await workerDb.destroy();
    if (tenantDb?.isInitialized) await tenantDb.destroy();
    if (f) {
      if (workerRole) {
        await f.owner.query(`DROP OWNED BY ${workerRole}`);
        await f.owner.query(`DROP ROLE ${workerRole}`);
      }
      await f.cleanup();
    }
  });
  const ctx = (who: typeof f.a, write = true) => ({
    tenantId: who.id,
    actorId: who.actor,
    requestId: randomUUID(),
    ...(write ? { write: { locationId: who.location, action: "test" } } : {}),
  });
  const source = () => ({ role: "tenant" as const, dataSource: tenantDb });
  const record = (tenant: string, key: string) => ({
    tenantId: tenant,
    storageKey: key,
    mimeType: "image/png" as const,
    sizeBytes: 42,
    sha256: "a".repeat(64),
  });
  it("revokes and regrants stable permissions under tenant isolation", async () => {
    const [{ id: membership }] = await f.owner.query(
      "SELECT m.id FROM tenant_membership m JOIN actor a ON a.app_user_id=m.user_id WHERE m.tenant_id=$1 AND a.id=$2",
      [f.a.id, f.a.readerActor],
    );
    await withOrmTenantTransaction(source(), ctx(f.a), (m) =>
      setOrmGrant(m, "membershipRole", membership, f.a.customRole, true),
    );
    const id = await withOrmTenantTransaction(source(), ctx(f.a), (m) =>
      setOrmGrant(m, "rolePermission", f.a.customRole, "customer.read", true),
    );
    const read = {
      tenantId: f.a.id,
      actorId: f.a.readerActor,
      requestId: randomUUID(),
    };
    expect(
      await withOrmTenantTransaction(source(), read, (m) =>
        hasOrmPermission(m, "customer.read", f.a.location),
      ),
    ).toBe(true);
    expect(
      await withOrmTenantTransaction(source(), ctx(f.a), (m) =>
        setOrmGrant(
          m,
          "rolePermission",
          f.a.customRole,
          "customer.read",
          false,
        ),
      ),
    ).toBe(id);
    expect(
      await withOrmTenantTransaction(source(), read, (m) =>
        hasOrmPermission(m, "customer.read", f.a.location),
      ),
    ).toBe(false);
    expect(
      await withOrmTenantTransaction(source(), ctx(f.a), (m) =>
        setOrmGrant(m, "rolePermission", f.a.customRole, "customer.read", true),
      ),
    ).toBe(id);
    await expect(
      withOrmTenantTransaction(source(), ctx(f.a), (m) =>
        setOrmGrant(m, "rolePermission", f.b.customRole, "customer.read", true),
      ),
    ).rejects.toThrow();
  });
  it("shares the same verified manager for permissions and media repositories", async () => {
    let escaped = tenantDb.manager;
    for (const kind of ["tenant", "media"] as const) {
      const work = async (manager: typeof tenantDb.manager) => {
        escaped = manager;
        expect(await hasOrmPermission(manager, "media.add", f.a.location)).toBe(
          true,
        );
        expect(
          await getVerifiedRepository(manager, MediaAssetEntity).count(),
        ).toBeGreaterThanOrEqual(0);
        return true;
      };
      if (kind === "tenant")
        expect(await withOrmTenantTransaction(source(), ctx(f.a), work)).toBe(
          true,
        );
      else
        expect(
          (await withMediaTenantTransaction(source(), ctx(f.a), work)).outcome,
        ).toBe("committed");
      expect(() => getVerifiedRepository(escaped, MediaAssetEntity)).toThrow(
        "An active scoped transaction is required",
      );
    }
  });

  it("rejects removal of the last admin and protected permissions", async () => {
    const [{ id: membership }] = await f.owner.query(
      "SELECT m.id FROM tenant_membership m JOIN actor a ON a.app_user_id=m.user_id WHERE m.tenant_id=$1 AND a.id=$2",
      [f.a.id, f.a.actor],
    );
    await expect(
      withOrmTenantTransaction(source(), ctx(f.a), (m) =>
        setOrmGrant(m, "membershipRole", membership, f.a.adminRole, false),
      ),
    ).rejects.toThrow();
    await expect(
      withOrmTenantTransaction(source(), ctx(f.a), (m) =>
        setOrmGrant(m, "rolePermission", f.a.adminRole, "role.manage", false),
      ),
    ).rejects.toThrow();
  });
  it("isolates media reads and uses the restricted worker reference function", async () => {
    const key = randomBytes(32).toString("hex");
    const catalog = new OrmMediaCatalog(source(), ctx(f.a));
    expect(
      await catalog.createWithFile(record(f.a.id, key), async () => {}),
    ).toEqual(expect.objectContaining({ outcome: "committed" }));
    const uploaded = await f.owner.query(
      "SELECT id FROM media_asset WHERE storage_key=$1",
      [key],
    );
    expect((await catalog.findById(f.a.id, uploaded[0].id))?.storageKey).toBe(
      key,
    );
    expect(
      await new OrmMediaCatalog(source(), ctx(f.b)).findById(
        f.b.id,
        uploaded[0].id,
      ),
    ).toBeNull();
    const worker = new OrmMediaWorker({ role: "worker", dataSource: workerDb });
    expect(await worker.withKeyLock(key, (referenced) => referenced())).toBe(
      true,
    );
    expect(
      await worker.withKeyLock("f".repeat(64), (referenced) => referenced()),
    ).toBe(false);
    await expect(workerDb.query("SELECT * FROM media_asset")).rejects.toThrow();
    await f.owner.query(`GRANT SELECT ON media_asset TO ${workerRole}`);
    try {
      await expect(
        worker.withKeyLock(key, (referenced) => referenced()),
      ).rejects.toThrow();
    } finally {
      await f.owner.query(`REVOKE SELECT ON media_asset FROM ${workerRole}`);
    }
  });
  it("rejects a security-definer function with the allowed name but wrong signature", async () => {
    await f.owner.query(
      "CREATE FUNCTION media_key_is_referenced(bigint) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT true $$",
    );
    await f.owner.query(
      "REVOKE ALL ON FUNCTION media_key_is_referenced(bigint) FROM PUBLIC",
    );
    await f.owner.query(
      `GRANT EXECUTE ON FUNCTION media_key_is_referenced(bigint) TO ${workerRole}`,
    );
    const work = jest.fn(async () => true);
    try {
      await expect(
        new OrmMediaWorker({
          role: "worker",
          dataSource: workerDb,
        }).withKeyLock("a".repeat(64), work),
      ).rejects.toThrow("Media reconciliation unavailable");
      expect(work).not.toHaveBeenCalled();
    } finally {
      await f.owner.query("DROP FUNCTION media_key_is_referenced(bigint)");
    }
  });

  it("fails closed if worker source is poisoned during setup or an active callback", async () => {
    const url = new URL(process.env.TEST_DATABASE_URL!);
    url.username = workerRole;
    url.password = "TestWorkerPassword1234";
    for (const phase of ["setup", "work"] as const) {
      const db = new DataSource({
        type: "postgres",
        url: url.toString(),
        extra: { options: `-c search_path=${f.schema}` },
      });
      await db.initialize();
      const paused = db.createQueryRunner(),
        failing = db.createQueryRunner();
      jest
        .spyOn(db, "createQueryRunner")
        .mockReturnValueOnce(paused)
        .mockReturnValueOnce(failing);
      const commit = jest.spyOn(paused, "commitTransaction");
      let ready!: () => void,
        resume!: () => void,
        destroying!: () => void,
        finish!: () => void,
        released!: () => void;
      const started = new Promise<void>((resolve) => {
          ready = resolve;
        }),
        gate = new Promise<void>((resolve) => {
          resume = resolve;
        });
      const destroyStarted = new Promise<void>((resolve) => {
          destroying = resolve;
        }),
        destroyGate = new Promise<void>((resolve) => {
          finish = resolve;
        });
      const reachedRelease = new Promise<void>((resolve) => {
        released = resolve;
      });
      const release = paused.release.bind(paused);
      jest.spyOn(paused, "release").mockImplementation(async () => {
        released();
        await release();
      });
      const query = paused.query.bind(paused);
      jest
        .spyOn(paused, "query")
        .mockImplementation(async (sql, parameters) => {
          const result = await query(sql, parameters);
          if (phase === "setup" && sql.includes("go-electric-media:")) {
            ready();
            await gate;
          }
          return result;
        });
      jest
        .spyOn(failing, "rollbackTransaction")
        .mockRejectedValue(new Error("rollback failed"));
      const destroy = db.destroy.bind(db),
        once = destroyGate.then(() => destroy());
      jest.spyOn(db, "destroy").mockImplementation(() => {
        destroying();
        return once;
      });
      const worker = new OrmMediaWorker({ role: "worker", dataSource: db });
      const callback = jest.fn(async (referenced: () => Promise<boolean>) => {
        if (phase === "work") {
          ready();
          await gate;
          await expect(referenced()).rejects.toThrow(
            "Worker transaction unavailable",
          );
        }
        return true;
      });
      const pending = worker.withKeyLock("a".repeat(64), callback).then(
        () => false,
        () => true,
      );
      await started;
      const other = worker
        .withKeyLock("b".repeat(64), async () => {
          throw new Error("fail");
        })
        .catch(() => null);
      await destroyStarted;
      resume();
      try {
        await reachedRelease;
        if (phase === "setup") expect(callback).not.toHaveBeenCalled();
        expect(commit).not.toHaveBeenCalled();
      } finally {
        finish();
      }
      expect(await pending).toBe(true);
      await other;
    }
  });

  it("does not remove an orphan when another worker poisons the source during its reference query", async () => {
    const url = new URL(process.env.TEST_DATABASE_URL!);
    url.username = workerRole;
    url.password = "TestWorkerPassword1234";
    const db = new DataSource({
      type: "postgres",
      url: url.toString(),
      extra: { options: `-c search_path=${f.schema}` },
    });
    await db.initialize();
    const checking = db.createQueryRunner(),
      poisoning = db.createQueryRunner();
    jest
      .spyOn(db, "createQueryRunner")
      .mockReturnValueOnce(checking)
      .mockReturnValueOnce(poisoning);
    let resumeReference!: () => void, referenceReached!: () => void;
    const referencePaused = new Promise<void>((resolve) => {
        referenceReached = resolve;
      }),
      referenceGate = new Promise<void>((resolve) => {
        resumeReference = resolve;
      });
    const query = checking.query.bind(checking);
    jest
      .spyOn(checking, "query")
      .mockImplementation(async (sql, parameters) => {
        const result = await query(sql, parameters);
        if (sql === "SELECT media_key_is_referenced($1::text) AS referenced") {
          expect(result).toEqual([{ referenced: false }]);
          referenceReached();
          await referenceGate;
        }
        return result;
      });
    jest
      .spyOn(poisoning, "rollbackTransaction")
      .mockRejectedValue(new Error("rollback failed"));
    const key = randomBytes(32).toString("hex"),
      remove = jest.fn(async () => {}),
      old = new Date("2020-01-01T00:00:00Z"),
      worker = new OrmMediaWorker({ role: "worker", dataSource: db });
    const reconcile = new MediaReconciler(
      {
        put: async () => {},
        read: async () => Buffer.alloc(0),
        remove,
        modifiedAt: async () => old,
        list: async () => [{ key, modifiedAt: old }],
      },
      worker,
    ).removeOrphans();
    try {
      await referencePaused;
      await worker
        .withKeyLock(randomBytes(32).toString("hex"), async () => {
          throw new Error("poison worker source");
        })
        .catch(() => undefined);
      expect(isSourcePoisoned(db)).toBe(true);
      resumeReference();
      await expect(reconcile).resolves.toEqual({ removed: 0, failed: 1 });
      expect(remove).not.toHaveBeenCalled();
      expect(db.isInitialized).toBe(false);
    } finally {
      resumeReference();
      await reconcile.catch(() => undefined);
      if (db.isInitialized) await db.destroy();
    }
  });

  it("keeps referenced media and removes an old orphan", async () => {
    const key = randomBytes(32).toString("hex"),
      orphan = randomBytes(32).toString("hex");
    expect(
      (
        await new OrmMediaCatalog(source(), ctx(f.a)).createWithFile(
          record(f.a.id, key),
          async () => {},
        )
      ).outcome,
    ).toBe("committed");
    const old = new Date("2020-01-01T00:00:00Z"),
      objects = new Set([key, orphan]);
    const storage = {
      put: async () => {},
      read: async () => Buffer.alloc(0),
      remove: async (id: string) => {
        objects.delete(id);
      },
      modifiedAt: async (id: string) => (objects.has(id) ? old : null),
      list: async () =>
        [...objects].map((id) => ({ key: id, modifiedAt: old })),
    };
    const worker = new OrmMediaWorker({ role: "worker", dataSource: workerDb });
    expect(await new MediaReconciler(storage, worker).removeOrphans()).toEqual({
      removed: 1,
      failed: 0,
    });
    expect([...objects]).toEqual([key]);
    await f.owner.query(
      `REVOKE EXECUTE ON FUNCTION media_key_is_referenced(text) FROM ${workerRole}`,
    );
    try {
      await expect(
        worker.withKeyLock(key, (referenced) => referenced()),
      ).rejects.toThrow();
    } finally {
      await f.owner.query(
        `GRANT EXECUTE ON FUNCTION media_key_is_referenced(text) TO ${workerRole}`,
      );
    }
  });

  it("checks permission after a concurrent revocation releases the admin lock", async () => {
    await withOrmTenantTransaction(source(), ctx(f.a), (m) =>
      setOrmGrant(m, "rolePermission", f.a.customRole, "media.add", true),
    );
    let start!: () => void, finish!: () => void;
    const ready = new Promise<void>((resolve) => {
        start = resolve;
      }),
      gate = new Promise<void>((resolve) => {
        finish = resolve;
      });
    const revoke = withOrmTenantTransaction(source(), ctx(f.a), async (m) => {
      await setOrmGrant(
        m,
        "rolePermission",
        f.a.customRole,
        "media.add",
        false,
      );
      start();
      await gate;
    });
    await ready;
    let wrote = false;
    const reader = {
      tenantId: f.a.id,
      actorId: f.a.readerActor,
      requestId: randomUUID(),
      write: { locationId: f.a.location, action: "upload" },
    };
    const pending = new OrmMediaCatalog(source(), reader).createWithFile(
      record(f.a.id, randomBytes(32).toString("hex")),
      async () => {
        wrote = true;
      },
    );
    let waiting = false;
    try {
      for (let i = 0; i < 100 && !waiting; i++) {
        const [row] = await f.owner.query(
          "SELECT EXISTS (SELECT 1 FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE a.application_name=$1 AND l.locktype='advisory' AND NOT l.granted) AS waiting",
          [tenantApp],
        );
        waiting = row.waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(waiting).toBe(true);
    } finally {
      finish();
    }
    await revoke;
    expect(await pending).toEqual({ outcome: "rolledBack" });
    expect(wrote).toBe(false);
  });

  it("serializes upload and worker and observes the committed reference", async () => {
    const key = randomBytes(32).toString("hex"),
      catalog = new OrmMediaCatalog(source(), ctx(f.a));
    let start!: () => void, finish!: () => void;
    const ready = new Promise<void>((resolve) => {
        start = resolve;
      }),
      gate = new Promise<void>((resolve) => {
        finish = resolve;
      });
    const upload = catalog.createWithFile(record(f.a.id, key), async () => {
      start();
      await gate;
    });
    await ready;
    const worker = new OrmMediaWorker({ role: "worker", dataSource: workerDb });
    const check = worker.withKeyLock(key, (referenced) => referenced());
    let waiting = false;
    try {
      for (let i = 0; i < 100 && !waiting; i++) {
        const [row] = await f.owner.query(
          "SELECT EXISTS (SELECT 1 FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE a.application_name=$1 AND l.locktype='advisory' AND NOT l.granted) AS waiting",
          [workerRole],
        );
        waiting = row.waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(waiting).toBe(true);
    } finally {
      finish();
    }
    expect((await upload).outcome).toBe("committed");
    expect(await check).toBe(true);
  });

  it("clears poisoned pooled context and treats release failure as unknown", async () => {
    const db = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities,
      extra: { options: `-c search_path=${f.schema}`, max: 1 },
    });
    await db.initialize();
    const before = db.createQueryRunner();
    await before.connect();
    const [{ pid }] = await before.query("SELECT pg_backend_pid() AS pid");
    await before.query("SELECT set_config('app.tenant_id',$1,false)", [f.b.id]);
    await before.release();
    const catalog = new OrmMediaCatalog(
      { role: "tenant", dataSource: db },
      ctx(f.a),
    );
    expect(
      (
        await catalog.createWithFile(
          record(f.a.id, randomBytes(32).toString("hex")),
          async () => {},
        )
      ).outcome,
    ).toBe("committed");
    const after = db.createQueryRunner();
    await after.connect();
    expect((await after.query("SELECT pg_backend_pid() AS pid"))[0].pid).toBe(
      pid,
    );
    expect(
      (
        await after.query(
          "SELECT current_setting('app.tenant_id',true) AS tenant",
        )
      )[0].tenant || "",
    ).toBe("");
    await after.release();
    const failed = db.createQueryRunner(),
      release = failed.release.bind(failed);
    jest.spyOn(db, "createQueryRunner").mockReturnValue(failed);
    jest.spyOn(failed, "release").mockImplementation(async () => {
      await release();
      throw new Error("release failed");
    });
    expect(
      await catalog.createWithFile(
        record(f.a.id, randomBytes(32).toString("hex")),
        async () => {},
      ),
    ).toEqual({ outcome: "unknown" });
    expect(db.isInitialized).toBe(false);
  });

  it("rejects forged and expired media managers and worker callbacks", async () => {
    let released = tenantDb.manager;
    const result = await withMediaTenantTransaction(
      source(),
      ctx(f.a),
      async (manager) => {
        released = manager;
        return true;
      },
    );
    expect(result.outcome).toBe("committed");
    for (const manager of [tenantDb.manager, released]) {
      expect(() => getVerifiedRepository(manager, MediaAssetEntity)).toThrow(
        "An active scoped transaction is required",
      );
      await expect(lockMediaKey(manager, "a".repeat(64))).rejects.toThrow(
        "An active scoped transaction is required",
      );
      await expect(
        mediaWriteAuthorization(manager, f.a.id, f.a.location),
      ).rejects.toThrow("An active scoped transaction is required");
    }
    let leaked!: () => Promise<boolean>;
    await new OrmMediaWorker({
      role: "worker",
      dataSource: workerDb,
    }).withKeyLock("a".repeat(64), async (ref) => {
      leaked = ref;
      return false;
    });
    await expect(leaked()).rejects.toThrow("Worker transaction unavailable");
  });

  it("destroys worker sources after rollback and release failures", async () => {
    const url = new URL(process.env.TEST_DATABASE_URL!);
    url.username = workerRole;
    url.password = "TestWorkerPassword1234";
    for (const failure of ["rollback", "release"] as const) {
      const db = new DataSource({
        type: "postgres",
        url: url.toString(),
        extra: { options: `-c search_path=${f.schema}` },
      });
      await db.initialize();
      const runner = db.createQueryRunner(),
        release = runner.release.bind(runner);
      jest.spyOn(db, "createQueryRunner").mockReturnValue(runner);
      if (failure === "rollback")
        jest
          .spyOn(runner, "rollbackTransaction")
          .mockRejectedValue(new Error("rollback failed"));
      else
        jest.spyOn(runner, "release").mockImplementation(async () => {
          await release();
          throw new Error("release failed");
        });
      const worker = new OrmMediaWorker({ role: "worker", dataSource: db });
      await expect(
        worker.withKeyLock("a".repeat(64), async () => {
          if (failure === "rollback") throw new Error("work failed");
          return true;
        }),
      ).rejects.toThrow("Media reconciliation unavailable");
      expect(db.isInitialized).toBe(false);
      await expect(
        worker.withKeyLock("a".repeat(64), async () => true),
      ).rejects.toThrow();
    }
  });

  it("reports unknown if a transaction runner cannot be acquired", async () => {
    const spy = jest
      .spyOn(tenantDb, "createQueryRunner")
      .mockImplementation(() => {
        throw new Error("checkout unavailable");
      });
    const write = jest.fn(async () => {});
    try {
      const catalog = new OrmMediaCatalog(source(), ctx(f.a));
      expect(
        await catalog.createWithFile(
          record(f.a.id, randomBytes(32).toString("hex")),
          write,
        ),
      ).toEqual({ outcome: "unknown" });
      expect(write).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("reports unknown after a lost commit response or failed rollback", async () => {
    for (const fail of ["commit", "rollback"] as const) {
      const db = new DataSource({
        type: "postgres",
        url: f.pool.options.connectionString,
        entities,
        extra: { options: `-c search_path=${f.schema}` },
      });
      await db.initialize();
      const runner = db.createQueryRunner();
      const commit = runner.commitTransaction.bind(runner);
      const release = runner.release.bind(runner);
      jest.spyOn(db, "createQueryRunner").mockReturnValue(runner);
      if (fail === "commit")
        jest.spyOn(runner, "commitTransaction").mockImplementation(async () => {
          await commit();
          throw new Error("lost response");
        });
      else
        jest
          .spyOn(runner, "rollbackTransaction")
          .mockRejectedValue(new Error("lost rollback"));
      const key = randomBytes(32).toString("hex");
      const catalog = new OrmMediaCatalog(
        { role: "tenant", dataSource: db },
        ctx(f.a),
      );
      const outcome = await catalog.createWithFile(
        record(f.a.id, key),
        async () => {
          if (fail === "rollback") throw new Error("file failed");
        },
      );
      expect(outcome).toEqual({ outcome: "unknown" });
      if (fail === "commit")
        expect(
          await f.owner.query(
            "SELECT id FROM media_asset WHERE storage_key=$1",
            [key],
          ),
        ).toHaveLength(1);
      if (db.isInitialized) {
        await release().catch(() => {});
        await db.destroy();
      }
    }
  });
  it("blocks both tenant scopes while the shared poisoned source is being destroyed", async () => {
    for (const first of ["media", "tenant"] as const) {
      const db = new DataSource({
        type: "postgres",
        url: f.pool.options.connectionString,
        entities,
        extra: { options: `-c search_path=${f.schema}` },
      });
      await db.initialize();
      const runner = db.createQueryRunner();
      const checkout = jest
        .spyOn(db, "createQueryRunner")
        .mockReturnValue(runner);
      jest
        .spyOn(runner, "rollbackTransaction")
        .mockRejectedValue(new Error("rollback failed"));
      let destroying!: () => void, finish!: () => void;
      const entered = new Promise<void>((resolve) => {
          destroying = resolve;
        }),
        gate = new Promise<void>((resolve) => {
          finish = resolve;
        });
      const destroy = db.destroy.bind(db);
      jest.spyOn(db, "destroy").mockImplementation(async () => {
        destroying();
        await gate;
        return destroy();
      });
      const scoped = { role: "tenant" as const, dataSource: db };
      const task =
        first === "media"
          ? withMediaTenantTransaction(scoped, ctx(f.a), async () => {
              throw new Error("failure");
            })
          : withOrmTenantTransaction(scoped, ctx(f.a), async () => {
              throw new Error("failure");
            }).catch(() => null);
      await entered;
      try {
        if (first === "media")
          await expect(
            withOrmTenantTransaction(scoped, ctx(f.a), async () => 1),
          ).rejects.toThrow("Tenant data source is unavailable");
        else
          expect(
            await withMediaTenantTransaction(scoped, ctx(f.a), async () => 1),
          ).toEqual({ outcome: "unknown" });
        expect(checkout).toHaveBeenCalledTimes(1);
      } finally {
        finish();
      }
      await task;
      expect(db.isInitialized).toBe(false);
    }
  });

  it("does not enter either callback when another scope poisons the source during setup", async () => {
    for (const first of ["tenant", "media"] as const) {
      const db = new DataSource({
        type: "postgres",
        url: f.pool.options.connectionString,
        entities,
        extra: { options: `-c search_path=${f.schema}` },
      });
      await db.initialize();
      const paused = db.createQueryRunner(),
        failing = db.createQueryRunner();
      const checkout = jest
        .spyOn(db, "createQueryRunner")
        .mockReturnValueOnce(paused)
        .mockReturnValueOnce(failing);
      let setupReady!: () => void,
        setupContinue!: () => void,
        destroyReady!: () => void,
        finishDestroy!: () => void;
      const ready = new Promise<void>((resolve) => {
          setupReady = resolve;
        }),
        gate = new Promise<void>((resolve) => {
          setupContinue = resolve;
        });
      const destroying = new Promise<void>((resolve) => {
          destroyReady = resolve;
        }),
        destroyGate = new Promise<void>((resolve) => {
          finishDestroy = resolve;
        });
      const query = paused.query.bind(paused);
      jest
        .spyOn(paused, "query")
        .mockImplementation(async (sql, parameters) => {
          const result = await query(sql, parameters);
          if (sql.includes("tenant_context_location()")) {
            setupReady();
            await gate;
          }
          return result;
        });
      let setupReleased!: () => void;
      const reachedRelease = new Promise<void>((resolve) => {
        setupReleased = resolve;
      });
      const release = paused.release.bind(paused);
      jest.spyOn(paused, "release").mockImplementation(async () => {
        setupReleased();
        await release();
      });
      jest
        .spyOn(failing, "rollbackTransaction")
        .mockRejectedValue(new Error("rollback failed"));
      const destroy = db.destroy.bind(db);
      const destroyOnce = destroyGate.then(() => destroy());
      jest.spyOn(db, "destroy").mockImplementation(() => {
        destroyReady();
        return destroyOnce;
      });
      const scoped = { role: "tenant" as const, dataSource: db };
      const callback = jest.fn(async () => true);
      const firstTask =
        first === "tenant"
          ? withOrmTenantTransaction(scoped, ctx(f.a), callback).catch(
              () => null,
            )
          : withMediaTenantTransaction(scoped, ctx(f.a), callback);
      await ready;
      const secondTask =
        first === "tenant"
          ? withMediaTenantTransaction(scoped, ctx(f.a), async () => {
              throw new Error("fail");
            })
          : withOrmTenantTransaction(scoped, ctx(f.a), async () => {
              throw new Error("fail");
            }).catch(() => null);
      await destroying;
      setupContinue();
      try {
        await reachedRelease;
        expect(callback).not.toHaveBeenCalled();
        expect(checkout).toHaveBeenCalledTimes(2);
      } finally {
        finishDestroy();
      }
      await Promise.all([firstTask, secondTask]);
      expect(callback).not.toHaveBeenCalled();
    }
  });

  it("rejects new capabilities and rolls back if another scope poisons during work", async () => {
    const db = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities,
      extra: { options: `-c search_path=${f.schema}` },
    });
    await db.initialize();
    const runner = db.createQueryRunner();
    jest.spyOn(db, "createQueryRunner").mockReturnValue(runner);
    const commit = jest.spyOn(runner, "commitTransaction");
    const result = await withMediaTenantTransaction(
      { role: "tenant", dataSource: db },
      ctx(f.a),
      async (manager) => {
        expect(await hasOrmPermission(manager, "media.add", f.a.location)).toBe(
          true,
        );
        poisonSource(db);
        expect(() => getVerifiedRepository(manager, MediaAssetEntity)).toThrow(
          "An active scoped transaction is required",
        );
        await expect(
          hasOrmPermission(manager, "media.add", f.a.location),
        ).rejects.toThrow("An active scoped transaction is required");
        return true;
      },
    );
    expect(result.outcome).toBe("rolledBack");
    expect(commit).not.toHaveBeenCalled();
    expect(db.isInitialized).toBe(false);
  });

  it("preserves a confirmed commit when another scope poisons the source afterward", async () => {
    const db = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities,
      extra: { options: `-c search_path=${f.schema}` },
    });
    await db.initialize();
    const runner = db.createQueryRunner();
    jest.spyOn(db, "createQueryRunner").mockReturnValue(runner);
    const commit = runner.commitTransaction.bind(runner);
    jest.spyOn(runner, "commitTransaction").mockImplementation(async () => {
      await commit();
      poisonSource(db);
    });
    const key = randomBytes(32).toString("hex");
    const result = await new OrmMediaCatalog(
      { role: "tenant", dataSource: db },
      ctx(f.a),
    ).createWithFile(record(f.a.id, key), async () => {});
    expect(result.outcome).toBe("committed");
    expect(
      await f.owner.query("SELECT id FROM media_asset WHERE storage_key=$1", [
        key,
      ]),
    ).toHaveLength(1);
    expect(db.isInitialized).toBe(false);
  });

  it("serializes competing attempts to remove the final two administrators", async () => {
    const members = await f.owner.query(
      "SELECT m.id,a.id AS actor FROM tenant_membership m JOIN actor a ON a.app_user_id=m.user_id WHERE m.tenant_id=$1 AND a.id=ANY($2::bigint[])",
      [f.a.id, [f.a.actor, f.a.readerActor]],
    );
    const first = members.find(
      (row: { actor: string }) => row.actor === f.a.actor,
    ).id;
    const second = members.find(
      (row: { actor: string }) => row.actor === f.a.readerActor,
    ).id;
    await withOrmTenantTransaction(source(), ctx(f.a), (m) =>
      setOrmGrant(m, "membershipRole", second, f.a.adminRole, true),
    );
    const reader = {
      tenantId: f.a.id,
      actorId: f.a.readerActor,
      requestId: randomUUID(),
      write: { locationId: f.a.location, action: "test" },
    };
    const attempts = await Promise.allSettled([
      withOrmTenantTransaction(source(), ctx(f.a), (m) =>
        setOrmGrant(m, "membershipRole", second, f.a.adminRole, false),
      ),
      withOrmTenantTransaction(source(), reader, (m) =>
        setOrmGrant(m, "membershipRole", first, f.a.adminRole, false),
      ),
    ]);
    expect(attempts.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const [{ count }] = await f.owner.query(
      "SELECT count(*)::int AS count FROM membership_role WHERE tenant_id=$1 AND role_id=$2 AND deleted_at IS NULL",
      [f.a.id, f.a.adminRole],
    );
    expect(count).toBe(1);
  });
});
