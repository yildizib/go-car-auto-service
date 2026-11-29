import "reflect-metadata";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm, utimes } from "node:fs/promises";
import { join } from "node:path";
import { Pool } from "pg";
import { DataSource } from "typeorm";
import { SharpMediaValidator } from "../src/adapters/media/sharp-media-validator";
import { PrivateFilesystem } from "../src/adapters/persistence/media/private-filesystem";
import { PostgresMediaCatalog } from "./legacy/media/postgres-media-catalog";
import { OrmMediaWorker } from "../src/adapters/persistence/media/orm-media-worker";
import { setGrant } from "./legacy/permissions/permission-repository";
import { withTenantTransaction } from "./legacy/tenant-transaction";
import {
  MediaReconciler,
  MediaService,
} from "../src/application/media/media-service";
import { MediaAuthorizer } from "../src/ports/media/media-storage";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
);
const auth: MediaAuthorizer = {
  canUpload: async (principal, tenant) => principal === tenant,
  canDownload: async (principal, record) => principal === record.tenantId,
};

describe("PostgreSQL media catalog and restricted reconciliation worker", () => {
  let fixture: TwoTenantFixture;
  let secondPool: Pool;
  let workerDb: DataSource;
  let root: string;
  let firstStorage: PrivateFilesystem;
  let secondStorage: PrivateFilesystem;
  let first: PostgresMediaCatalog;
  let second: PostgresMediaCatalog;
  let worker: OrmMediaWorker;
  const suffix = randomBytes(8).toString("hex");
  const secondRole = `ge302_tenant_${suffix}`;
  const workerRole = `ge302_worker_${suffix}`;
  let secondRoleCreated = false;
  let workerRoleCreated = false;
  const tenantPassword = "TestTenantPassword1234";
  const workerPassword = "TestWorkerPassword1234";
  const staffPassword = "TestStaffPassword12345";
  const platformPassword = "TestPlatformPassword123";
  jest.setTimeout(60000);

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url) throw new Error("TEST_DATABASE_URL required");
    fixture = await createTwoTenantFixture(url);
    root = await mkdtemp(join(process.cwd(), ".media-integration-"));
    firstStorage = await PrivateFilesystem.fromEnvironment({
      MEDIA_ROOT: root,
    });
    secondStorage = await PrivateFilesystem.fromEnvironment({
      MEDIA_ROOT: root,
    });
    const common = {
      ...process.env,
      DATABASE_URL: url,
      PGOPTIONS: `-c search_path=${fixture.schema}`,
    };
    execFileSync(
      process.execPath,
      ["dist/adapters/persistence/provision-tenant-role.js"],
      {
        env: {
          ...common,
          TENANT_DB_ROLE: secondRole,
          TENANT_DB_PASSWORD: tenantPassword,
        },
        stdio: "pipe",
      },
    );
    secondRoleCreated = true;
    execFileSync(
      process.execPath,
      ["dist/adapters/persistence/media/provision-media-worker-role.js"],
      {
        env: {
          ...common,
          MEDIA_WORKER_DB_ROLE: workerRole,
          MEDIA_WORKER_DB_PASSWORD: workerPassword,
          TENANT_DB_PASSWORD: tenantPassword,
          STAFF_AUTH_DB_PASSWORD: staffPassword,
          PLATFORM_AUTH_DB_PASSWORD: platformPassword,
        },
        stdio: "pipe",
      },
    );
    workerRoleCreated = true;
    execFileSync(
      process.execPath,
      ["dist/adapters/persistence/media/provision-media-worker-role.js"],
      {
        env: {
          ...common,
          MEDIA_WORKER_DB_ROLE: workerRole,
          MEDIA_WORKER_DB_PASSWORD: workerPassword,
          TENANT_DB_PASSWORD: tenantPassword,
          STAFF_AUTH_DB_PASSWORD: staffPassword,
          PLATFORM_AUTH_DB_PASSWORD: platformPassword,
        },
        stdio: "pipe",
      },
    );
    // Simulate a deployment whose role default is REPEATABLE READ. The worker
    // must override it so reference checks refresh after a blocked key lock.
    await fixture.owner.query(
      `ALTER ROLE ${workerRole} SET default_transaction_isolation='repeatable read'`,
    );
    const secondUrl = new URL(url);
    secondUrl.username = secondRole;
    secondUrl.password = tenantPassword;
    secondPool = new Pool({
      connectionString: secondUrl.toString(),
      options: `-c search_path=${fixture.schema}`,
      max: 2,
      application_name: secondRole,
    });
    const workerUrl = new URL(url);
    workerUrl.username = workerRole;
    workerUrl.password = workerPassword;
    workerDb = new DataSource({
      type: "postgres",
      url: workerUrl.toString(),
      extra: {
        options: `-c search_path=${fixture.schema}`,
        max: 2,
        application_name: workerRole,
      },
    });
    await workerDb.initialize();
    worker = new OrmMediaWorker({ role: "worker", dataSource: workerDb });
    first = new PostgresMediaCatalog(fixture.pool, {
      tenantId: fixture.a.id,
      actorId: fixture.a.actor,
      requestId: randomUUID(),
      write: { action: "ignored", locationId: fixture.a.location },
    });
    second = new PostgresMediaCatalog(secondPool, {
      tenantId: fixture.b.id,
      actorId: fixture.b.actor,
      requestId: randomUUID(),
      write: { action: "ignored", locationId: fixture.b.location },
    });
  });

  afterAll(async () => {
    if (secondPool) await secondPool.end();
    if (workerDb?.isInitialized) await workerDb.destroy();
    if (fixture) {
      if (secondRoleCreated)
        await fixture.owner.query(`DROP OWNED BY ${secondRole}`);
      if (workerRoleCreated)
        await fixture.owner.query(`DROP OWNED BY ${workerRole}`);
      if (secondRoleCreated)
        await fixture.owner.query(`DROP ROLE ${secondRole}`);
      if (workerRoleCreated)
        await fixture.owner.query(`DROP ROLE ${workerRole}`);
      await fixture.cleanup();
    }
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("requires distinct owner, tenant, staff and platform credentials", () => {
    const credentials = {
      ...process.env,
      DATABASE_URL: process.env.TEST_DATABASE_URL!,
      PGOPTIONS: `-c search_path=${fixture.schema}`,
      MEDIA_WORKER_DB_ROLE: workerRole,
      MEDIA_WORKER_DB_PASSWORD: workerPassword,
      TENANT_DB_PASSWORD: tenantPassword,
      STAFF_AUTH_DB_PASSWORD: staffPassword,
      PLATFORM_AUTH_DB_PASSWORD: platformPassword,
    };
    for (const name of [
      "TENANT_DB_PASSWORD",
      "STAFF_AUTH_DB_PASSWORD",
      "PLATFORM_AUTH_DB_PASSWORD",
    ] as const) {
      for (const value of ["", workerPassword]) {
        expect(() =>
          execFileSync(
            process.execPath,
            ["dist/adapters/persistence/media/provision-media-worker-role.js"],
            { env: { ...credentials, [name]: value }, stdio: "pipe" },
          ),
        ).toThrow();
      }
    }
    const ownerUrl = new URL(credentials.DATABASE_URL);
    ownerUrl.password = workerPassword;
    expect(() =>
      execFileSync(
        process.execPath,
        ["dist/adapters/persistence/media/provision-media-worker-role.js"],
        {
          env: { ...credentials, DATABASE_URL: ownerUrl.toString() },
          stdio: "pipe",
        },
      ),
    ).toThrow();
    expect(() =>
      execFileSync(
        process.execPath,
        ["dist/adapters/persistence/media/provision-media-worker-role.js"],
        { env: credentials, stdio: "pipe" },
      ),
    ).not.toThrow();
  });

  it("refuses to repurpose an unrelated existing database role", async () => {
    const unmanaged = `ge302_unmanaged_${randomBytes(8).toString("hex")}`;
    await fixture.owner.query(
      `CREATE ROLE ${unmanaged} LOGIN PASSWORD 'UnmanagedPassword1234'`,
    );
    try {
      expect(() =>
        execFileSync(
          process.execPath,
          ["dist/adapters/persistence/media/provision-media-worker-role.js"],
          {
            env: {
              ...process.env,
              DATABASE_URL: process.env.TEST_DATABASE_URL,
              PGOPTIONS: `-c search_path=${fixture.schema}`,
              MEDIA_WORKER_DB_ROLE: unmanaged,
              MEDIA_WORKER_DB_PASSWORD: "ReplacementPassword1234",
              TENANT_DB_PASSWORD: tenantPassword,
              STAFF_AUTH_DB_PASSWORD: staffPassword,
              PLATFORM_AUTH_DB_PASSWORD: platformPassword,
            },
            stdio: "pipe",
          },
        ),
      ).toThrow();
      const result = await fixture.owner.query(
        "SELECT shobj_description(oid,'pg_authid') AS marker FROM pg_roles WHERE rolname=$1",
        [unmanaged],
      );
      expect(result[0].marker).toBeNull();
    } finally {
      await fixture.owner.query(`DROP ROLE ${unmanaged}`);
    }
  });

  it("verifies worker access before reporting success on an empty root", async () => {
    expect(await readdir(root)).toEqual([]);
    const workerUrl = new URL(process.env.TEST_DATABASE_URL!);
    workerUrl.username = workerRole;
    workerUrl.password = workerPassword;
    const run = (connection: string) =>
      spawnSync(process.execPath, ["dist/adapters/media/reconcile.js"], {
        env: {
          ...process.env,
          MEDIA_WORKER_DATABASE_URL: connection,
          MEDIA_WORKER_DB_ROLE: workerRole,
          MEDIA_ROOT: root,
          PGOPTIONS: `-c search_path=${fixture.schema}`,
        },
        encoding: "utf8",
      });
    const valid = run(workerUrl.toString());
    expect(valid.status).toBe(0);
    expect(JSON.parse(valid.stdout)).toEqual({ removed: 0, failed: 0 });
    workerUrl.password = "WrongWorkerPassword1234";
    const invalid = run(workerUrl.toString());
    expect(invalid.status).not.toBe(0);
    expect(invalid.stderr).toContain("Media reconciliation failed");
    expect(invalid.stderr).not.toContain(workerUrl.password);
    expect(invalid.stderr).not.toContain(root);
    const tenantUrl = new URL(process.env.TEST_DATABASE_URL!);
    tenantUrl.username = secondRole;
    tenantUrl.password = tenantPassword;
    const unsafe = run(tenantUrl.toString());
    expect(unsafe.status).not.toBe(0);
    expect(unsafe.stderr).not.toContain(tenantPassword);
  });

  it("runs the restricted reconciliation command without exposing media keys", async () => {
    const orphan = randomBytes(32).toString("hex");
    await firstStorage.put(orphan, png);
    const old = new Date(Date.now() - 2 * 86400000);
    await utimes(join(root, orphan), old, old);
    const workerUrl = new URL(process.env.TEST_DATABASE_URL!);
    workerUrl.username = workerRole;
    workerUrl.password = workerPassword;
    const output = execFileSync(
      process.execPath,
      ["dist/adapters/media/reconcile.js"],
      {
        env: {
          ...process.env,
          MEDIA_WORKER_DATABASE_URL: workerUrl.toString(),
          MEDIA_WORKER_DB_ROLE: workerRole,
          MEDIA_ROOT: root,
          PGOPTIONS: `-c search_path=${fixture.schema}`,
        },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    expect(JSON.parse(output)).toMatchObject({ removed: 1, failed: 0 });
    expect(output).not.toContain(orphan);
  });

  it("separates two tenant logins and protects referenced files across tenants", async () => {
    const a = new MediaService(
      firstStorage,
      first,
      auth,
      new SharpMediaValidator(),
    );
    const b = new MediaService(
      secondStorage,
      second,
      auth,
      new SharpMediaValidator(),
    );
    const assetA = await a.upload(fixture.a.id, fixture.a.id, "image/png", png);
    const assetB = await b.upload(fixture.b.id, fixture.b.id, "image/png", png);
    expect(
      (await b.download(fixture.b.id, fixture.b.id, assetB.id)).bytes,
    ).toEqual(png);
    await expect(
      b.download(fixture.b.id, fixture.b.id, assetA.id),
    ).rejects.toThrow("not found");
    await expect(
      b.download("untrusted", fixture.b.id, assetB.id),
    ).rejects.toThrow("denied");
    await expect(workerDb.query("SELECT * FROM media_asset")).rejects.toThrow();
    const recordA = (await first.findById(fixture.a.id, assetA.id))!;
    const recordB = (await second.findById(fixture.b.id, assetB.id))!;
    // A separate process with its own adapter reads the same private mount.
    const secondProcess = execFileSync(
      process.execPath,
      [
        "-e",
        `
      const { PrivateFilesystem } = require('./dist/adapters/persistence/media/private-filesystem.js');
      (async () => {
        const storage = await PrivateFilesystem.fromEnvironment(process.env);
        const bytes = await storage.read(process.env.MEDIA_TEST_KEY);
        process.stdout.write(bytes.toString('base64'));
      })().catch(() => process.exit(1));
    `,
      ],
      {
        env: {
          ...process.env,
          MEDIA_ROOT: root,
          MEDIA_TEST_KEY: recordA.storageKey,
        },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    expect(Buffer.from(secondProcess, "base64")).toEqual(png);
    expect(
      await worker.withKeyLock(recordA.storageKey, (referenced) =>
        referenced(),
      ),
    ).toBe(true);
    expect(
      await worker.withKeyLock(recordB.storageKey, (referenced) =>
        referenced(),
      ),
    ).toBe(true);
    const old = new Date(Date.now() - 2 * 86400000);
    await utimes(join(root, recordA.storageKey), old, old);
    await utimes(join(root, recordB.storageKey), old, old);
    const orphan = "f".repeat(64);
    await firstStorage.put(orphan, png);
    await utimes(join(root, orphan), old, old);
    expect(
      await new MediaReconciler(secondStorage, worker).removeOrphans(),
    ).toEqual({ removed: 1, failed: 0 });
    expect((await readdir(root)).sort()).toEqual(
      [recordA.storageKey, recordB.storageKey].sort(),
    );
    const ownerSource = new DataSource({
      type: "postgres",
      url: process.env.TEST_DATABASE_URL,
      extra: { options: `-c search_path=${fixture.schema}` },
    });
    await ownerSource.initialize();
    try {
      const unsafe = new OrmMediaWorker({
        role: "worker",
        dataSource: ownerSource,
      });
      await expect(
        unsafe.withKeyLock(recordA.storageKey, async () => true),
      ).rejects.toThrow("unavailable");
    } finally {
      await ownerSource.destroy();
    }
    const denied = new PostgresMediaCatalog(fixture.pool, {
      tenantId: fixture.a.id,
      actorId: fixture.a.readerActor,
      requestId: randomUUID(),
      write: { action: "ignored", locationId: fixture.a.location },
    });
    await expect(
      new MediaService(
        firstStorage,
        denied,
        auth,
        new SharpMediaValidator(),
      ).upload(fixture.a.id, fixture.a.id, "image/png", png),
    ).rejects.toThrow("not committed");
  });

  it("fails closed if the worker has table privileges or cannot check references", async () => {
    const key = randomBytes(32).toString("hex");
    await firstStorage.put(key, png);
    await fixture.owner.query(`GRANT SELECT ON media_asset TO ${workerRole}`);
    try {
      await expect(
        worker.withKeyLock(key, (referenced) => referenced()),
      ).rejects.toThrow("unavailable");
      expect(await firstStorage.read(key)).toEqual(png);
    } finally {
      await fixture.owner.query(
        `REVOKE SELECT ON media_asset FROM ${workerRole}`,
      );
    }
    await fixture.owner.query(`GRANT SELECT ON customer TO ${workerRole}`);
    try {
      await expect(
        worker.withKeyLock(key, (referenced) => referenced()),
      ).rejects.toThrow("unavailable");
    } finally {
      await fixture.owner.query(`REVOKE SELECT ON customer FROM ${workerRole}`);
    }
    await fixture.owner.query(
      `REVOKE EXECUTE ON FUNCTION media_key_is_referenced(text) FROM ${workerRole}`,
    );
    try {
      await expect(
        worker.withKeyLock(key, (referenced) => referenced()),
      ).rejects.toThrow("unavailable");
      expect(await firstStorage.read(key)).toEqual(png);
    } finally {
      await fixture.owner.query(
        `GRANT EXECUTE ON FUNCTION media_key_is_referenced(text) TO ${workerRole}`,
      );
      await firstStorage.remove(key);
    }
  });

  it("observes a permission revocation committed while upload waits", async () => {
    const admin = {
      tenantId: fixture.a.id,
      actorId: fixture.a.actor,
      requestId: randomUUID(),
      write: { action: "grant", locationId: fixture.a.location },
    };
    await withTenantTransaction(fixture.pool, admin, (client) =>
      setGrant(
        client,
        "rolePermission",
        fixture.a.customRole,
        "media.add",
        true,
      ),
    );
    let started!: () => void;
    let finish!: () => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const revoke = withTenantTransaction(
      fixture.pool,
      admin,
      async (client) => {
        await setGrant(
          client,
          "rolePermission",
          fixture.a.customRole,
          "media.add",
          false,
        );
        started();
        await gate;
      },
    );
    await ready;
    const reader = new PostgresMediaCatalog(secondPool, {
      tenantId: fixture.a.id,
      actorId: fixture.a.readerActor,
      requestId: randomUUID(),
      write: { action: "ignored", locationId: fixture.a.location },
    });
    const before = (await readdir(root)).sort();
    const upload = new MediaService(
      firstStorage,
      reader,
      auth,
      new SharpMediaValidator(),
    ).upload(fixture.a.id, fixture.a.id, "image/png", png);
    let waiting = false;
    try {
      for (let attempt = 0; attempt < 100 && !waiting; attempt++) {
        waiting = (
          await fixture.owner.query(
            `SELECT EXISTS (
          SELECT 1 FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid
          WHERE a.application_name=$1 AND l.locktype='advisory' AND NOT l.granted
        ) AS waiting`,
            [secondRole],
          )
        )[0].waiting as boolean;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(waiting).toBe(true);
    } finally {
      finish();
    }
    await revoke;
    await expect(upload).rejects.toThrow("not committed");
    expect((await readdir(root)).sort()).toEqual(before);
  });

  it("cleans file on confirmed database rollback", async () => {
    await fixture.owner.query(
      "ALTER TABLE media_asset ADD CONSTRAINT ge302_reject_new CHECK (mime_type <> 'image/png') NOT VALID",
    );
    const before = (await readdir(root)).sort();
    try {
      const service = new MediaService(
        firstStorage,
        first,
        auth,
        new SharpMediaValidator(),
      );
      await expect(
        service.upload(fixture.a.id, fixture.a.id, "image/png", png),
      ).rejects.toThrow("not committed");
      expect((await readdir(root)).sort()).toEqual(before);
    } finally {
      await fixture.owner.query(
        "ALTER TABLE media_asset DROP CONSTRAINT ge302_reject_new",
      );
    }
  });

  it("serializes reconciliation behind a real in-flight upload lock", async () => {
    const key = randomBytes(32).toString("hex");
    let started!: () => void;
    let finish!: () => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const upload = first.createWithFile(
      {
        tenantId: fixture.a.id,
        storageKey: key,
        mimeType: "image/png",
        sizeBytes: png.length,
        sha256: createHash("sha256").update(png).digest("hex"),
      },
      async () => {
        await firstStorage.put(key, png);
        started();
        await gate;
      },
    );
    await ready;
    const lookup = worker.withKeyLock(key, (referenced) => referenced());
    let waiting = false;
    try {
      for (let attempt = 0; attempt < 100 && !waiting; attempt++) {
        waiting = (
          await fixture.owner.query(
            `SELECT EXISTS (
          SELECT 1 FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid
          WHERE a.application_name=$1 AND l.locktype='advisory' AND NOT l.granted
        ) AS waiting`,
            [workerRole],
          )
        )[0].waiting as boolean;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(waiting).toBe(true);
    } finally {
      finish();
    }
    expect((await upload).outcome).toBe("committed");
    expect(await lookup).toBe(true);
  });

  it("retains committed media when the COMMIT response is lost", async () => {
    const unreliable = new Proxy(fixture.pool, {
      get(target, property) {
        if (property !== "connect")
          return Reflect.get(target, property, target);
        return async () => {
          const client = await target.connect();
          const query = client.query.bind(client);
          Object.defineProperty(client, "query", {
            value: async (...args: unknown[]) => {
              const result = await Reflect.apply(query, client, args);
              if (args[0] === "COMMIT")
                throw new Error("simulated lost commit reply");
              return result;
            },
          });
          return client;
        };
      },
    });
    const catalog = new PostgresMediaCatalog(unreliable, {
      tenantId: fixture.a.id,
      actorId: fixture.a.actor,
      requestId: randomUUID(),
      write: { action: "ignored", locationId: fixture.a.location },
    });
    const before = new Set(await readdir(root));
    await expect(
      new MediaService(
        firstStorage,
        catalog,
        auth,
        new SharpMediaValidator(),
      ).upload(fixture.a.id, fixture.a.id, "image/png", png),
    ).rejects.toThrow("unknown");
    const added = (await readdir(root)).filter((key) => !before.has(key));
    expect(added).toHaveLength(1);
    expect(
      await worker.withKeyLock(added[0], (referenced) => referenced()),
    ).toBe(true);
    const old = new Date(Date.now() - 2 * 86400000);
    await utimes(join(root, added[0]), old, old);
    expect(
      await new MediaReconciler(secondStorage, worker).removeOrphans(),
    ).toEqual({ removed: 0, failed: 0 });
  });
});
