import "reflect-metadata";
import { randomBytes, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, rmdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import sharp from "sharp";
import { DataSource } from "typeorm";
import { SharpMediaValidator } from "../src/adapters/media/sharp-media-validator";
import { PrivateFilesystem } from "../src/adapters/persistence/media/private-filesystem";
import { OrmVisitMediaUploadCatalog } from "../src/adapters/persistence/media/orm-visit-media-upload-catalog";
import { VisitMediaUploadKey1800000000022 } from "../src/adapters/persistence/migrations/1800000000022-VisitMediaUploadKey";
import { VisitMediaUpload } from "../src/application/media/visit-media-upload";
import { runtimeEntities } from "../src/adapters/persistence/orm/runtime-entities";
import { withOrmTenantTransaction } from "../src/adapters/persistence/orm/tenant-scope";
import { setOrmGrant } from "../src/adapters/persistence/permissions/orm-permission-repository";
import { tokenHash } from "../src/domain/staff-auth/password";
import { MAX_MEDIA_BYTES } from "../src/ports/media/media-storage";
import { configureApp } from "../src/app";
import { VisitMediaModule } from "../src/adapters/http/visit-media/module";
import { OperationsModule } from "../src/adapters/http/operations/module";
import { VisitTimelineModule } from "../src/adapters/http/visit-timeline/module";
import { VisitModule } from "../src/adapters/http/visit/module";
import { OperationService } from "../src/application/operations/service";
import { VisitTimelineService } from "../src/application/visit-timeline/service";
import { VisitService } from "../src/application/visit/service";
import { ScopedOperations } from "../src/adapters/persistence/operations/scoped-operations";
import { ScopedVisitTimeline } from "../src/adapters/persistence/visit/visit-timeline.repository";
import { ScopedVisits } from "../src/adapters/persistence/visit/scoped-visits";
import { ScopedVisitMedia } from "../src/adapters/persistence/media/scoped-visit-media";
import { StaffContextService } from "../src/application/staff-context/service";
import { StaffAuthService } from "../src/application/staff-auth/service";
import {
  OrmStaffAuthAudit,
  OrmStaffAuthStore,
} from "../src/adapters/persistence/staff-auth/orm-store";
import { OrmStaffContextStore } from "../src/adapters/persistence/staff-context/store";
import {
  createTwoTenantFixture,
  FixtureTenant,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

describe("visit media upload PostgreSQL catalog", () => {
  let f: TwoTenantFixture;
  let db: DataSource;
  let db2: DataSource;
  let staffDb: DataSource;
  const staffRole = `ge207_staff_${randomBytes(6).toString("hex")}`;
  let staffRoleCreated = false;
  let visit: string;
  let otherVisit: string;
  let foreignVisit: string;
  const hashes = new Map<string, string>();
  const tokens = new Map<string, string>();
  jest.setTimeout(60000);

  const context = (
    tenant: FixtureTenant,
    actor = tenant.actor,
    location = tenant.location,
  ) => ({
    tenantId: tenant.id,
    actorId: actor,
    requestId: randomUUID(),
    write: { locationId: location, action: "media.add" },
  });
  const catalog = (
    tenant: FixtureTenant,
    actor = tenant.actor,
    location = tenant.location,
  ) =>
    new OrmVisitMediaUploadCatalog(
      { role: "tenant", dataSource: db },
      context(tenant, actor, location),
      hashes.get(actor)!,
    );
  const record = (tenant: FixtureTenant) => ({
    tenantId: tenant.id,
    storageKey: randomBytes(32).toString("hex"),
    mimeType: "image/png" as const,
    sizeBytes: 10,
    sha256: "a".repeat(64),
  });

  async function makeVisit(
    tenant: FixtureTenant,
    location: string,
  ): Promise<string> {
    const q = f.owner;
    await q.startTransaction();
    try {
      await q.query(
        "SELECT set_config('app.tenant_id',$1,true),set_config('app.actor_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
        [tenant.id, tenant.actor, randomUUID(), new Date().toISOString()],
      );
      const [customer] = await q.query(
        "INSERT INTO customer(tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES($1,'person','Test','Customer','1','active',now(),$2) RETURNING id",
        [tenant.id, tenant.actor],
      );
      const plate = randomBytes(8).toString("hex");
      const [vehicle] = await q.query(
        "INSERT INTO vehicle(tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES($1,$2,$2,'active',now(),$3) RETURNING id",
        [tenant.id, plate, tenant.actor],
      );
      await q.query(
        "INSERT INTO vehicle_customer(tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES($1,$2,$3,now(),now(),$4)",
        [tenant.id, vehicle.id, customer.id, tenant.actor],
      );
      const [row] = await q.query(
        "INSERT INTO service_visit(tenant_id,location_id,customer_id,vehicle_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by) VALUES($1,$2,$3,$4,'Test','TEST',1,'work','open',now(),$5) RETURNING id",
        [tenant.id, location, customer.id, vehicle.id, tenant.actor],
      );
      const [user] = await q.query(
        "SELECT app_user_id FROM actor WHERE id=$1",
        [tenant.actor],
      );
      await q.query(
        "INSERT INTO visit_handover(tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES($1,$2,'dropoff','Test','1',$3,now(),$4)",
        [tenant.id, row.id, user.app_user_id, tenant.actor],
      );
      await q.commitTransaction();
      return row.id as string;
    } catch (error) {
      await q.rollbackTransaction();
      throw error;
    }
  }

  beforeAll(async () => {
    if (!process.env.TEST_DATABASE_URL)
      throw new Error("TEST_DATABASE_URL required");
    f = await createTwoTenantFixture(process.env.TEST_DATABASE_URL);
    execFileSync(
      process.execPath,
      ["dist/adapters/persistence/staff-auth/provision-staff-role.js"],
      {
        env: {
          ...process.env,
          DATABASE_URL: process.env.TEST_DATABASE_URL,
          PGOPTIONS: `-c search_path=${f.schema}`,
          STAFF_AUTH_DB_ROLE: staffRole,
          STAFF_AUTH_DB_PASSWORD: "Ge207StaffTestPassword",
          TENANT_DB_PASSWORD: "TestOnlyPassword1234",
        },
        stdio: "pipe",
      },
    );
    staffRoleCreated = true;
    const staffUrl = new URL(process.env.TEST_DATABASE_URL);
    staffUrl.username = staffRole;
    staffUrl.password = "Ge207StaffTestPassword";
    staffDb = new DataSource({
      type: "postgres",
      url: staffUrl.toString(),
      entities: [...runtimeEntities.staff],
      extra: { options: `-c search_path=${f.schema}` },
    });
    await staffDb.initialize();
    db = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities: [...runtimeEntities.tenant],
      extra: { options: `-c search_path=${f.schema}` },
    });
    await db.initialize();
    db2 = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities: [...runtimeEntities.tenant],
      extra: { options: `-c search_path=${f.schema}` },
    });
    await db2.initialize();
    for (const actor of [f.a.actor, f.a.readerActor, f.b.actor]) {
      const token = randomBytes(32).toString("base64url");
      tokens.set(actor, token);
      const hash = tokenHash(token)!;
      hashes.set(actor, hash);
      const [user] = await f.owner.query(
        "SELECT app_user_id FROM actor WHERE id=$1",
        [actor],
      );
      await f.owner.query(
        "INSERT INTO auth_session(user_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES($1,$2,$3,now()+interval '1 hour',now()+interval '1 day',now(),$4)",
        [user.app_user_id, randomBytes(32).toString("hex"), hash, f.system],
      );
    }
    visit = await makeVisit(f.a, f.a.location);
    otherVisit = await makeVisit(f.a, f.a.otherLocation);
    foreignVisit = await makeVisit(f.b, f.b.location);
  });
  afterAll(async () => {
    if (staffDb?.isInitialized) await staffDb.destroy();
    if (db2?.isInitialized) await db2.destroy();
    if (db?.isInitialized) await db.destroy();
    if (staffRoleCreated) {
      await f.owner.query(`DROP OWNED BY ${staffRole}`);
      await f.owner.query(`DROP ROLE ${staffRole}`);
    }
    if (f) await f.cleanup();
  });

  it("commits one asset and link and returns identical replay without another file", async () => {
    const key = randomUUID();
    const write = jest.fn().mockResolvedValue(undefined);
    const first = await catalog(f.a).createOrReplay(
      visit,
      key,
      record(f.a),
      write,
    );
    const replay = await catalog(f.a).createOrReplay(
      visit,
      key,
      record(f.a),
      write,
    );
    expect(first.outcome).toBe("created");
    expect(replay).toEqual({ ...first, outcome: "replayed" });
    expect(write).toHaveBeenCalledTimes(1);
    if (first.outcome !== "created") throw new Error("expected creation");
    expect(first.media).toEqual(
      expect.objectContaining({
        visitId: visit,
        version: "1",
        createdAt: expect.stringMatching(
          /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/,
        ),
      }),
    );
    const rows = await f.owner.query(
      "SELECT v.id,v.asset_id,a.storage_key FROM visit_media v JOIN media_asset a ON a.tenant_id=v.tenant_id AND a.id=v.asset_id WHERE v.tenant_id=$1 AND v.visit_id=$2 AND v.upload_key=$3",
      [f.a.id, visit, key],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(first.media.id);
    expect(rows[0].asset_id).toBe(first.media.assetId);
    expect(
      await catalog(f.a).createOrReplay(
        visit,
        key,
        { ...record(f.a), sha256: "b".repeat(64) },
        write,
      ),
    ).toEqual({ outcome: "conflict" });
    expect(
      await catalog(f.a).createOrReplay(
        visit,
        key,
        { ...record(f.a), sizeBytes: 11 },
        write,
      ),
    ).toEqual({ outcome: "conflict" });
    expect(
      await catalog(f.a).createOrReplay(
        visit,
        key,
        { ...record(f.a), mimeType: "image/jpeg" },
        write,
      ),
    ).toEqual({ outcome: "conflict" });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("serializes concurrent same-key requests across instances", async () => {
    const key = randomUUID();
    const write = jest.fn().mockResolvedValue(undefined);
    const outcomes = await Promise.all([
      catalog(f.a).createOrReplay(visit, key, record(f.a), write),
      new OrmVisitMediaUploadCatalog(
        { role: "tenant", dataSource: db2 },
        context(f.a),
        hashes.get(f.a.actor)!,
      ).createOrReplay(visit, key, record(f.a), write),
    ]);
    expect(outcomes.map((v) => v.outcome).sort()).toEqual([
      "created",
      "replayed",
    ]);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("denies cross-tenant, wrong location and insufficient permissions before file write", async () => {
    const write = jest.fn();
    expect(
      (
        await catalog(f.a).createOrReplay(
          foreignVisit,
          randomUUID(),
          record(f.a),
          write,
        )
      ).outcome,
    ).toBe("not_found");
    expect(
      (
        await catalog(f.a).createOrReplay(
          otherVisit,
          randomUUID(),
          record(f.a),
          write,
        )
      ).outcome,
    ).toBe("not_found");
    expect(
      (
        await catalog(f.a, f.a.readerActor).createOrReplay(
          visit,
          randomUUID(),
          record(f.a),
          write,
        )
      ).outcome,
    ).toBe("forbidden");
    expect(write).not.toHaveBeenCalled();
  });

  it("rolls back metadata if file writing fails", async () => {
    const key = randomUUID();
    const result = await catalog(f.a).createOrReplay(
      visit,
      key,
      record(f.a),
      async () => {
        throw new Error("disk failure");
      },
    );
    expect(result.outcome).toBe("rolledBack");
    expect(
      await f.owner.query(
        "SELECT id FROM visit_media WHERE tenant_id=$1 AND upload_key=$2",
        [f.a.id, key],
      ),
    ).toHaveLength(0);
  });

  it("reserves deleted upload keys and rejects a closed visit", async () => {
    const target = await makeVisit(f.a, f.a.location);
    const key = randomUUID();
    const write = jest.fn().mockResolvedValue(undefined);
    const created = await catalog(f.a).createOrReplay(
      target,
      key,
      record(f.a),
      write,
    );
    if (created.outcome !== "created") throw new Error("expected creation");
    const q = f.owner;
    await q.startTransaction();
    try {
      await q.query(
        "SELECT set_config('app.tenant_id',$1,true),set_config('app.actor_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
        [f.a.id, f.a.actor, randomUUID(), new Date().toISOString()],
      );
      await q.query(
        "UPDATE visit_media SET deleted_at=now(), deleted_by=$1, updated_at=now(), updated_by=$1 WHERE id=$2",
        [f.a.actor, created.media.id],
      );
      await q.commitTransaction();
    } catch (error) {
      await q.rollbackTransaction();
      throw error;
    }
    expect(
      await catalog(f.a).createOrReplay(target, key, record(f.a), write),
    ).toEqual({ outcome: "conflict" });
    const indexes = await q.query(
      "SELECT indexdef FROM pg_indexes WHERE schemaname=current_schema() AND indexname='visit_media_upload_key'",
    );
    expect(indexes[0].indexdef).toContain("upload_key IS NOT NULL");
    expect(indexes[0].indexdef).not.toContain("deleted_at");
    await q.startTransaction();
    try {
      await q.query(
        "SELECT set_config('app.tenant_id',$1,true),set_config('app.actor_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
        [f.a.id, f.a.actor, randomUUID(), new Date().toISOString()],
      );
      const [user] = await q.query(
        "SELECT app_user_id FROM actor WHERE id=$1",
        [f.a.actor],
      );
      await q.query(
        "INSERT INTO visit_handover(tenant_id,visit_id,kind,person_name,staff_user_id,created_at,created_by) VALUES($1,$2,'pickup','Test',$3,now(),$4)",
        [f.a.id, target, user.app_user_id, f.a.actor],
      );
      await q.query(
        "UPDATE service_visit SET status='closed',closed_at=now(),result_summary='Done',updated_at=now(),updated_by=$1 WHERE id=$2",
        [f.a.actor, target],
      );
      await q.commitTransaction();
    } catch (error) {
      await q.rollbackTransaction();
      throw error;
    }
    expect(
      await catalog(f.a).createOrReplay(
        target,
        randomUUID(),
        record(f.a),
        write,
      ),
    ).toEqual({ outcome: "conflict" });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("rolls back both asset and link after a failure following file write", async () => {
    const key = randomUUID();
    const candidate = record(f.a);
    const write = jest.fn().mockResolvedValue(undefined);
    await f.owner.query(
      "ALTER TABLE visit_media ADD CONSTRAINT ge207_test_reject_link CHECK (purpose <> 'intake') NOT VALID",
    );
    try {
      expect(
        await catalog(f.a).createOrReplay(visit, key, candidate, write),
      ).toEqual({ outcome: "rolledBack" });
      expect(write).toHaveBeenCalledTimes(1);
      expect(
        await f.owner.query("SELECT id FROM media_asset WHERE storage_key=$1", [
          candidate.storageKey,
        ]),
      ).toHaveLength(0);
      expect(
        await f.owner.query(
          "SELECT id FROM visit_media WHERE tenant_id=$1 AND upload_key=$2",
          [f.a.id, key],
        ),
      ).toHaveLength(0);
    } finally {
      await f.owner.query(
        "ALTER TABLE visit_media DROP CONSTRAINT ge207_test_reject_link",
      );
    }
  });

  it("retains a committed private file when the commit acknowledgement is lost, then replays it", async () => {
    const root = await mkdtemp(join(process.cwd(), ".ge207-test-media-"));
    const storage = await PrivateFilesystem.fromEnvironment({
      MEDIA_ROOT: root,
    });
    const png = await sharp({
      create: { width: 1, height: 1, channels: 3, background: "#ff0000" },
    })
      .png()
      .toBuffer();
    const key = randomUUID();
    const runner = db.createQueryRunner();
    const commit = runner.commitTransaction.bind(runner);
    jest.spyOn(runner, "commitTransaction").mockImplementation(async () => {
      await commit();
      throw new Error("lost acknowledgement");
    });
    const runnerSpy = jest
      .spyOn(db, "createQueryRunner")
      .mockReturnValueOnce(runner);
    try {
      const service = new VisitMediaUpload(
        storage,
        catalog(f.a),
        new SharpMediaValidator(),
      );
      await expect(
        service.upload(f.a.id, visit, key, "image/png", png),
      ).rejects.toMatchObject({
        code: "unavailable",
      });
      runnerSpy.mockRestore();
      const files = await readdir(root);
      expect(files).toHaveLength(1);
      const replay = await service.upload(f.a.id, visit, key, "image/png", png);
      expect(replay.replayed).toBe(true);
      expect(await storage.read(files[0])).toEqual(png);
      const [asset] = await f.owner.query(
        "SELECT a.storage_key FROM media_asset a JOIN visit_media v ON v.asset_id=a.id AND v.tenant_id=a.tenant_id WHERE v.id=$1",
        [replay.media.id],
      );
      expect(asset.storage_key).toBe(files[0]);
      expect(await readdir(root)).toEqual(files);
    } finally {
      runnerSpy.mockRestore();
      for (const file of await readdir(root)) await unlink(join(root, file));
      await rmdir(root);
    }
  });

  it("rechecks permissions after waiting for the tenant grant lock", async () => {
    const source = { role: "tenant" as const, dataSource: db };
    for (const permission of ["visit.read", "media.add"] as const) {
      await withOrmTenantTransaction(source, context(f.a), (manager) =>
        setOrmGrant(
          manager,
          "rolePermission",
          f.a.customRole,
          permission,
          true,
        ),
      );
    }
    let release!: () => void;
    let locked!: () => void;
    const acquired = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const revoke = withOrmTenantTransaction(
      source,
      context(f.a),
      async (manager) => {
        await setOrmGrant(
          manager,
          "rolePermission",
          f.a.customRole,
          "media.add",
          false,
        );
        locked();
        await gate;
      },
    );
    await acquired;
    const write = jest.fn();
    let attempted!: () => void;
    const waiting = new Promise<void>((resolve) => {
      attempted = resolve;
    });
    const runner = db.createQueryRunner();
    const query = runner.query.bind(runner);
    jest.spyOn(runner, "query").mockImplementation(async (sql, parameters) => {
      if (sql.includes("go-electric-admin:")) attempted();
      return query(sql, parameters);
    });
    const spy = jest.spyOn(db, "createQueryRunner").mockReturnValueOnce(runner);
    const pending = catalog(f.a, f.a.readerActor).createOrReplay(
      visit,
      randomUUID(),
      record(f.a),
      write,
    );
    await waiting;
    release();
    await revoke;
    expect(await pending).toEqual({ outcome: "forbidden" });
    expect(write).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("serves authenticated raw upload, replay, listing and private content over HTTP", async () => {
    const root = await mkdtemp(join(process.cwd(), ".ge207-http-media-"));
    let app: INestApplication | undefined;
    try {
      const target = await makeVisit(f.a, f.a.location);
      const staff = { role: "staff" as const, dataSource: staffDb };
      const auth = new StaffAuthService(
        new OrmStaffAuthStore(staff, staffRole),
        new OrmStaffAuthAudit(staff, staffRole, f.system),
      );
      const contextService = new StaffContextService(
        auth,
        new OrmStaffContextStore(staff, staffRole),
      );
      const service = new ScopedVisitMedia(
        contextService,
        { role: "tenant", dataSource: db },
        () => PrivateFilesystem.fromEnvironment({ MEDIA_ROOT: root }),
        new SharpMediaValidator(),
      );
      const module = await Test.createTestingModule({
        imports: [VisitMediaModule.register(service)],
      }).compile();
      app = module.createNestApplication({ bodyParser: false });
      configureApp(app);
      await app.listen(0, "127.0.0.1");
      const api = request(app.getHttpServer());
      const path = `/api/v1/visits/${target}/media`;
      const spec = await api.get("/api/v1/openapi.json").expect(200);
      expect(
        spec.body.paths["/api/v1/visits/{visitId}/media"].post.requestBody
          .content,
      ).toHaveProperty("image/png");
      expect(
        spec.body.paths["/api/v1/visits/{visitId}/media/{linkId}/content"].get
          .responses["200"].content,
      ).toHaveProperty("image/jpeg");
      const token = tokens.get(f.a.actor)!;
      const headers = {
        Authorization: `Bearer ${token}`,
        "X-Tenant-Id": f.a.id,
        "X-Location-Id": f.a.location,
      };
      const key = randomUUID();
      const png = await sharp({
        create: { width: 2, height: 2, channels: 3, background: "#abcdef" },
      })
        .png()
        .toBuffer();
      const created = await api
        .post(path)
        .set(headers)
        .set("Content-Type", "image/png")
        .set("Idempotency-Key", key)
        .send(png)
        .expect(201);
      expect(created.body).toEqual(
        expect.objectContaining({
          visitId: target,
          id: expect.any(String),
          assetId: expect.any(String),
          version: "1",
          mimeType: "image/png",
          sizeBytes: png.length,
          sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
          createdAt: expect.stringMatching(
            /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/,
          ),
        }),
      );
      expect(created.body.storageKey).toBeUndefined();
      const replay = await api
        .post(path)
        .set(headers)
        .set("Content-Type", "image/png")
        .set("Idempotency-Key", key)
        .send(png)
        .expect(200);
      expect(replay.body).toEqual(created.body);
      const different = await sharp({
        create: { width: 1, height: 1, channels: 3, background: "#000000" },
      })
        .png()
        .toBuffer();
      await api
        .post(path)
        .set(headers)
        .set("Content-Type", "image/png")
        .set("Idempotency-Key", key)
        .send(different)
        .expect(409);
      expect((await api.get(path).set(headers).expect(200)).body.items).toEqual(
        [created.body],
      );
      const content = await api
        .get(`${path}/${created.body.id}/content`)
        .set(headers)
        .expect(200);
      expect(content.headers["cache-control"]).toBe("private, no-store");
      expect(content.headers["x-content-type-options"]).toBe("nosniff");
      expect(content.body).toEqual(png);
      expect(
        (
          await api
            .get(`${path}/${created.body.id}/content?download=true`)
            .set(headers)
            .expect(200)
        ).headers["content-disposition"],
      ).toMatch(/^attachment/);
      await api
        .post(path)
        .set(headers)
        .set("Content-Type", "image/png")
        .set("Idempotency-Key", key)
        .send(Buffer.from("bad"))
        .expect(415);
      await api
        .post(path)
        .set(headers)
        .set("Content-Type", "image/jpeg")
        .set("Idempotency-Key", key.toUpperCase())
        .send(png)
        .expect(400);
      await api
        .post(path)
        .set(headers)
        .set("Content-Type", "text/plain")
        .set("Idempotency-Key", key)
        .send("bad")
        .expect(415);
      await api
        .post(path)
        .set(headers)
        .set("Content-Type", "image/png")
        .set("Idempotency-Key", randomUUID())
        .send(Buffer.alloc(MAX_MEDIA_BYTES + 1))
        .expect(413);
      await api.get(path).expect(401);
      await api
        .get(`/api/v1/visits/${foreignVisit}/media`)
        .set(headers)
        .expect(404);
      await api
        .post(`/api/v1/visits/${otherVisit}/media`)
        .set(headers)
        .set("Content-Type", "image/png")
        .set("Idempotency-Key", randomUUID())
        .send(png)
        .expect(404);
      const address = app.getHttpServer().address() as { port: number };
      const beforeBody = await new Promise<number>((resolve, reject) => {
        const partial = httpRequest(
          {
            hostname: "127.0.0.1",
            port: address.port,
            method: "POST",
            path,
            headers: {
              Authorization: `Bearer ${tokens.get(f.a.readerActor)!}`,
              "X-Tenant-Id": f.a.id,
              "X-Location-Id": f.a.location,
              "Idempotency-Key": randomUUID(),
              "Content-Type": "image/png",
              "Content-Length": "1000000",
            },
          },
          (response) => {
            resolve(response.statusCode!);
            response.resume();
            partial.destroy();
          },
        );
        partial.on("error", reject);
        partial.setTimeout(5000, () =>
          partial.destroy(new Error("authorization waited for upload body")),
        );
        partial.write(png);
      });
      expect(beforeBody).toBe(403);
      const unsupportedBeforeBody = await new Promise<number>(
        (resolve, reject) => {
          const partial = httpRequest(
            {
              hostname: "127.0.0.1",
              port: address.port,
              method: "POST",
              path: path.toUpperCase(),
              headers: {
                ...headers,
                "Idempotency-Key": randomUUID(),
                "Content-Type": "application/json",
                "Content-Length": "1000000",
              },
            },
            (response) => {
              resolve(response.statusCode!);
              response.resume();
              partial.destroy();
            },
          );
          partial.on("error", reject);
          partial.setTimeout(5000, () =>
            partial.destroy(new Error("parser consumed the upload")),
          );
          partial.write("{");
        },
      );
      expect(unsupportedBeforeBody).toBe(415);
      const chunkedStatus = await new Promise<number>((resolve, reject) => {
        const streaming = httpRequest(
          {
            hostname: "127.0.0.1",
            port: address.port,
            method: "POST",
            path,
            headers: {
              ...headers,
              "Idempotency-Key": randomUUID(),
              "Content-Type": "image/png",
              "Transfer-Encoding": "chunked",
            },
          },
          (response) => {
            resolve(response.statusCode!);
            response.resume();
          },
        );
        streaming.on("error", reject);
        streaming.setTimeout(5000, () =>
          streaming.destroy(new Error("chunked upload timed out")),
        );
        streaming.end(Buffer.alloc(MAX_MEDIA_BYTES + 1));
      });
      expect(chunkedStatus).toBe(413);
      const source = { role: "tenant" as const, dataSource: db };
      await withOrmTenantTransaction(source, context(f.a), (manager) =>
        setOrmGrant(
          manager,
          "rolePermission",
          f.a.customRole,
          "media.add",
          true,
        ),
      );
      let preflightDone!: () => void;
      let continueUpload!: () => void;
      const preflight = new Promise<void>((resolve) => {
        preflightDone = resolve;
      });
      const uploadGate = new Promise<void>((resolve) => {
        continueUpload = resolve;
      });
      const authorize = service.authorizeUpload.bind(service);
      const authorizationSpy = jest
        .spyOn(service, "authorizeUpload")
        .mockImplementation(async (...args) => {
          await authorize(...args);
          preflightDone();
          await uploadGate;
        });
      const result = new Promise<number>((resolve, reject) => {
        const streaming = httpRequest(
          {
            hostname: "127.0.0.1",
            port: address.port,
            method: "POST",
            path,
            headers: {
              Authorization: `Bearer ${tokens.get(f.a.readerActor)!}`,
              "X-Tenant-Id": f.a.id,
              "X-Location-Id": f.a.location,
              "Idempotency-Key": randomUUID(),
              "Content-Type": "image/png",
              "Content-Length": String(png.length),
            },
          },
          (response) => {
            resolve(response.statusCode!);
            response.resume();
          },
        );
        streaming.on("error", reject);
        streaming.setTimeout(5000, () =>
          streaming.destroy(new Error("upload timed out")),
        );
        streaming.write(png.subarray(0, 1));
        void (async () => {
          await preflight;
          await withOrmTenantTransaction(source, context(f.a), (manager) =>
            setOrmGrant(
              manager,
              "rolePermission",
              f.a.customRole,
              "media.add",
              false,
            ),
          );
          continueUpload();
          streaming.end(png.subarray(1));
        })().catch(reject);
      });
      expect(await result).toBe(403);
      authorizationSpy.mockRestore();
      await unlink(join(root, (await readdir(root))[0]));
      await api
        .get(`${path}/${created.body.id}/content`)
        .set(headers)
        .expect(503);
      await f.owner.startTransaction();
      try {
        await f.owner.query(
          "SELECT set_config('app.tenant_id',$1,true),set_config('app.actor_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
          [f.a.id, f.a.actor, randomUUID(), new Date().toISOString()],
        );
        await f.owner.query(
          "UPDATE service_visit SET status='canceled',cancellation_reason='Test',updated_at=now(),updated_by=$1 WHERE id=$2",
          [f.a.actor, target],
        );
        await f.owner.commitTransaction();
      } catch (error) {
        await f.owner.rollbackTransaction();
        throw error;
      }
      await api
        .post(path)
        .set(headers)
        .set("Content-Type", "image/png")
        .set("Idempotency-Key", randomUUID())
        .send(png)
        .expect(409);
    } finally {
      if (app) await app.close();
      for (const file of await readdir(root)) await unlink(join(root, file));
      await rmdir(root);
    }
  });

  it("creates photo-only operations and restores voided links under the restricted tenant role", async () => {
    const root = await mkdtemp(join(process.cwd(), ".ge308-media-"));
    let app: INestApplication | undefined;
    try {
      const target = await makeVisit(f.a, f.a.location);
      const wrongVisit = await makeVisit(f.a, f.a.location);
      const staff = { role: "staff" as const, dataSource: staffDb };
      const tenant = { role: "tenant" as const, dataSource: db };
      const auth = new StaffAuthService(
        new OrmStaffAuthStore(staff, staffRole),
        new OrmStaffAuthAudit(staff, staffRole, f.system),
      );
      const contextService = new StaffContextService(
        auth,
        new OrmStaffContextStore(staff, staffRole),
      );
      const service = new ScopedVisitMedia(
        contextService,
        tenant,
        () => PrivateFilesystem.fromEnvironment({ MEDIA_ROOT: root }),
        new SharpMediaValidator(),
      );
      const module = await Test.createTestingModule({
        imports: [
          VisitMediaModule.register(service),
          OperationsModule.register(
            new OperationService(new ScopedOperations(contextService, tenant)),
          ),
          VisitTimelineModule.register(
            new VisitTimelineService(
              new ScopedVisitTimeline(contextService, tenant),
            ),
          ),
          VisitModule.register(
            new VisitService(new ScopedVisits(contextService, tenant, auth)),
          ),
        ],
      }).compile();
      app = module.createNestApplication({ bodyParser: false });
      configureApp(app);
      await app.listen(0, "127.0.0.1");
      const api = request(app.getHttpServer());
      const headers = {
        Authorization: `Bearer ${tokens.get(f.a.actor)!}`,
        "X-Tenant-Id": f.a.id,
        "X-Location-Id": f.a.location,
      };
      const foreignHeaders = {
        Authorization: `Bearer ${tokens.get(f.b.actor)!}`,
        "X-Tenant-Id": f.b.id,
        "X-Location-Id": f.b.location,
      };
      const png = await sharp({
        create: { width: 2, height: 2, channels: 3, background: "#abcdef" },
      })
        .png()
        .toBuffer();
      const media = `/api/v1/visits/${target}/media`;
      const operations = `/api/v1/visits/${target}/operations`;
      const idempotencyKey = randomUUID();
      const photoOnly = (bytes: Buffer, title = "Jant fotoğrafı") =>
        api
          .post(`${media}/free-operation`)
          .set(headers)
          .set("Idempotency-Key", idempotencyKey)
          .set("Content-Type", "image/png")
          .set("X-Operation-Title", encodeURIComponent(title))
          .send(bytes);
      await photoOnly(Buffer.from("not a PNG")).expect(415);
      await api.get(operations).set(headers).expect(200, { items: [] });
      expect(await readdir(root)).toEqual([]);
      const initial = await photoOnly(png).expect(201);
      const replay = await photoOnly(png).expect(200, initial.body);
      await photoOnly(png, "Different title").expect(409);
      const timeline = `/api/v1/visits/${target}/timeline`;
      const initialRequest = initial.headers["x-request-id"];
      const timelineList = await api.get(timeline).set(headers).expect(200);
      const initialGroups = timelineList.body.items.filter(
        (group: { requestId: string }) => group.requestId === initialRequest,
      );
      expect(initialGroups).toEqual([
        {
          requestId: initialRequest,
          actorName: "A",
          createdAt: initial.body.createdAt,
          eventCount: 2,
          eventTypes: expect.arrayContaining([
            { action: "media.add", subjectType: "service_operation" },
            { action: "media.add", subjectType: "visit_media" },
          ]),
        },
      ]);
      const replayRequest = replay.headers["x-request-id"];
      await api.get(`${timeline}/${replayRequest}`).set(headers).expect(404);
      expect(
        await f.owner.query(
          "SELECT id FROM audit_event WHERE tenant_id=$1 AND request_id=$2",
          [f.a.id, replayRequest],
        ),
      ).toEqual([]);
      await api
        .get(`${timeline}/${initialRequest}`)
        .set(foreignHeaders)
        .expect(404);
      const operationId = initial.body.operationId;
      const detail = `${operations}/${operationId}`;
      const opMedia = `${media}/operations/${operationId}`;
      await api
        .get(detail)
        .set(headers)
        .expect(200)
        .expect(({ body }) => {
          expect(body.operation).toMatchObject({
            title: "Jant fotoğrafı",
            kind: "free",
            note: null,
            createdBy: f.a.actor,
            version: "1",
          });
        });
      await api.get(media).set(headers).expect(200, { items: [] });
      await api
        .get(opMedia)
        .set(headers)
        .expect(200, { items: [initial.body] });
      await api
        .get(`${opMedia}/${initial.body.id}/content`)
        .set(headers)
        .expect(200, png);
      await api
        .get(`${opMedia}/${initial.body.id}/content`)
        .set(foreignHeaders)
        .expect(404);
      const voidInitial = `${opMedia}/${initial.body.id}/void`;
      await api
        .post(voidInitial)
        .set(headers)
        .send({ version: "1" })
        .expect(409);

      const uploadIntake = (
        visitId: string,
        selected: Record<string, string>,
      ) =>
        api
          .post(`/api/v1/visits/${visitId}/media`)
          .set(selected)
          .set("Content-Type", "image/png")
          .set("Idempotency-Key", randomUUID())
          .send(png)
          .expect(201);
      const wrong = await uploadIntake(wrongVisit, headers);
      const foreign = await uploadIntake(foreignVisit, foreignHeaders);
      const link = (sourceLinkId: string) =>
        api.post(`${opMedia}/link`).set(headers).send({ sourceLinkId });
      await link(wrong.body.id).expect(404);
      await link(foreign.body.id).expect(404);
      const intake = await uploadIntake(target, headers);
      const shared = await link(intake.body.id).expect(200);
      await link(intake.body.id).expect(200, shared.body);
      await api
        .get(`${opMedia}/${shared.body.id}/content`)
        .set(headers)
        .expect(200, png);
      const reader = {
        ...headers,
        Authorization: `Bearer ${tokens.get(f.a.readerActor)!}`,
      };
      const setReaderPermission = (
        permission:
          | "visit.read"
          | "history.read"
          | "media.void_open"
          | "trash.read"
          | "trash.restore",
        granted = true,
      ) =>
        withOrmTenantTransaction(tenant, context(f.a), (manager) =>
          setOrmGrant(
            manager,
            "rolePermission",
            f.a.customRole,
            permission,
            granted,
          ),
        );
      const parts = `${detail}/parts`;
      const { body: part } = await api
        .post(parts)
        .set(headers)
        .send({ name: "Seal", quantity: "1" })
        .expect(201);
      await setReaderPermission("visit.read", false);
      await api.get("/api/v1/visits").set(reader).expect(403);
      await api.get(opMedia).set(reader).expect(403);
      await api
        .get(`${media}/${intake.body.id}/content`)
        .set(reader)
        .expect(403);
      await api.get(parts).set(reader).expect(403);

      await setReaderPermission("visit.read");
      await api.get("/api/v1/visits").set(reader).expect(200);
      await api
        .patch(`${parts}/${part.id}`)
        .set(reader)
        .send({
          version: part.version,
          name: "Replacement seal",
          quantity: "2",
        })
        .expect(403);
      await api
        .post(`${media}/free-operation`)
        .set(reader)
        .set("Content-Type", "image/png")
        .set("Idempotency-Key", randomUUID())
        .set("X-Operation-Title", "Unauthorized photo")
        .send(png)
        .expect(403);
      await api
        .post(opMedia)
        .set(reader)
        .set("Content-Type", "image/png")
        .set("Idempotency-Key", randomUUID())
        .send(png)
        .expect(403);
      await api
        .post(`${opMedia}/${shared.body.id}/void`)
        .set(reader)
        .send({ version: shared.body.version })
        .expect(403);
      await api
        .post(voidInitial)
        .set(headers)
        .send({ version: "1" })
        .expect(200);
      await api
        .get(`${opMedia}/${initial.body.id}/content`)
        .set(headers)
        .expect(404);
      await api
        .post(`${opMedia}/${shared.body.id}/void`)
        .set(headers)
        .send({ version: "1" })
        .expect(409);
      await api
        .patch(detail)
        .set(headers)
        .send({
          version: "1",
          title: "Documented repair",
          note: "Seal changed",
        })
        .expect(200);
      const voided = await api
        .post(`${opMedia}/${shared.body.id}/void`)
        .set(headers)
        .send({ version: "1" })
        .expect(200);
      await api.get(opMedia).set(headers).expect(200, { items: [] });
      const trash = "/api/v1/trash/media-links";
      const trashed = `${trash}/${shared.body.id}`;
      const restore = `${trashed}/restore`;
      await api.get(trash).expect(401);
      await api.get(trashed).expect(401);
      await api.post(restore).send({ version: "2" }).expect(401);
      await setReaderPermission("trash.read");
      await api.get(trash).set(reader).expect(403);
      await setReaderPermission("media.void_open");
      const { body: deleted } = await api.get(trashed).set(reader).expect(200);
      expect(deleted).toEqual({
        id: shared.body.id,
        version: "2",
        visitId: target,
        locationId: f.a.location,
        operationId,
        assetId: intake.body.assetId,
        deletedAt: expect.stringMatching(/Z$/),
        deletedBy: f.a.actor,
      });
      expect(
        await f.owner.query(
          `SELECT m.deleted_by, e.created_by, m.deleted_at=e.created_at AS same_time,
                  to_char(m.deleted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS time
           FROM visit_media m JOIN audit_event e ON e.subject_id=m.id AND e.tenant_id=m.tenant_id
           WHERE m.id=$1 AND e.subject_type='visit_media' AND e.action='delete' AND e.request_id=$2`,
          [shared.body.id, voided.headers["x-request-id"]],
        ),
      ).toEqual([
        {
          deleted_by: f.a.actor,
          created_by: f.a.actor,
          same_time: true,
          time: deleted.deletedAt,
        },
      ]);
      const deletedPage = await api
        .get(`${trash}?limit=1`)
        .set(reader)
        .expect(200);
      expect(deletedPage.body.items).toEqual([deleted]);
      await api.get(`${trash}?limit=0`).set(reader).expect(400);
      await api.get(`${trash}/01`).set(reader).expect(400);
      await api.get(`${trash}/${intake.body.id}`).set(headers).expect(404);
      await api.get(trash).set(foreignHeaders).expect(200, { items: [] });
      await api.get(trashed).set(foreignHeaders).expect(404);
      await api
        .post(restore)
        .set(foreignHeaders)
        .send({ version: "2" })
        .expect(404);
      await api
        .get(trashed)
        .set({ ...headers, "X-Location-Id": f.a.otherLocation })
        .expect(403);
      await api.post(restore).set(reader).send({ version: "2" }).expect(403);
      await setReaderPermission("trash.restore");
      await api.post(restore).set(reader).send({ version: 2 }).expect(400);
      await api.post(restore).set(reader).send({ version: "1" }).expect(409);

      const replacement = await link(intake.body.id).expect(200);
      expect(replacement.body.id).not.toBe(shared.body.id);
      const conflict = await api
        .post(restore)
        .set(reader)
        .send({ version: "2" })
        .expect(409);
      await api.get(trashed).set(reader).expect(200, deleted);
      expect(
        await f.owner.query("SELECT id FROM audit_event WHERE request_id=$1", [
          conflict.headers["x-request-id"],
        ]),
      ).toEqual([]);
      await api
        .post(`${opMedia}/${replacement.body.id}/void`)
        .set(headers)
        .send({ version: "1" })
        .expect(200);

      const filesBeforeRestore = (await readdir(root)).sort();
      const responses = await Promise.all(
        [1, 2].map(() => api.post(restore).set(reader).send({ version: "2" })),
      );
      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      const restored = responses.find(({ status }) => status === 200)!;
      expect(restored.body).toEqual({ id: shared.body.id, version: "3" });
      expect((await readdir(root)).sort()).toEqual(filesBeforeRestore);
      await api.get(trashed).set(reader).expect(404);
      await api
        .get(`${opMedia}/${shared.body.id}/content`)
        .set(headers)
        .expect(200, png);
      const events = await f.owner.query(
        `SELECT e.created_by, e.location_id, e.visit_id, e.request_id, e.before_data, e.after_data,
                m.updated_by, m.updated_at=e.created_at AS same_time,
                to_char(m.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS time
         FROM audit_event e JOIN visit_media m ON m.id=e.subject_id AND m.tenant_id=e.tenant_id
         WHERE e.tenant_id=$1 AND e.subject_type='visit_media' AND e.subject_id=$2 AND e.action='restore'`,
        [f.a.id, shared.body.id],
      );
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        created_by: f.a.readerActor,
        updated_by: f.a.readerActor,
        same_time: true,
        location_id: f.a.location,
        visit_id: target,
        request_id: restored.headers["x-request-id"],
        before_data: { deleted_at: expect.any(String) },
        after_data: { deleted_at: null, deleted_by: null },
      });
      const restoreRequest = restored.headers["x-request-id"];
      await api.get(`${timeline}/${restoreRequest}`).set(reader).expect(403);
      await setReaderPermission("history.read");
      const restoreTimeline = await api
        .get(`${timeline}/${restoreRequest}`)
        .set(reader)
        .expect(200);
      expect(restoreTimeline.body).toMatchObject({
        requestId: restoreRequest,
        createdAt: events[0].time,
        actorName: "Reader",
        events: [
          {
            action: "restore",
            subjectType: "visit_media",
            actorName: "Reader",
            createdAt: events[0].time,
            before: {},
            after: {},
          },
        ],
      });
      await api
        .post(`${opMedia}/${shared.body.id}/void`)
        .set(headers)
        .send({ version: "3" })
        .expect(200);
      await api
        .get(`${media}/${intake.body.id}/content`)
        .set(headers)
        .expect(200, png);
      await api
        .patch(detail)
        .set(headers)
        .send({ version: "2", title: "Repair", note: null })
        .expect(400);
      const lastImage = await api
        .post(opMedia)
        .set(headers)
        .set("Content-Type", "image/png")
        .set("Idempotency-Key", randomUUID())
        .send(png)
        .expect(201);
      const [edit, removal] = await Promise.all([
        api
          .patch(detail)
          .set(headers)
          .send({ version: "2", title: "Repair", note: null }),
        api
          .post(`${opMedia}/${lastImage.body.id}/void`)
          .set(headers)
          .send({ version: "1" }),
      ]);
      expect([
        [200, 409],
        [400, 200],
      ]).toContainEqual([edit.status, removal.status]);
      const after = await api.get(detail).set(headers).expect(200);
      const remaining = await api.get(opMedia).set(headers).expect(200);
      expect(
        after.body.operation.note !== null || remaining.body.items.length === 1,
      ).toBe(true);
      const spec = await api.get("/api/v1/openapi.json").expect(200);
      expect(
        spec.body.paths["/api/v1/visits/{visitId}/media/free-operation"].post
          .requestBody.content,
      ).toHaveProperty("image/png");
      expect(spec.body.paths[trash].get.responses["200"].content).toBeDefined();
      expect(
        spec.body.paths[`${trash}/{id}`].get.responses["404"],
      ).toBeDefined();
      expect(
        spec.body.paths[`${trash}/{id}/restore`].post.responses["409"],
      ).toBeDefined();
      const visitPath = `/api/v1/visits/${target}`;
      const active = await api.get(visitPath).set(headers).expect(200);
      const closed = await api
        .post(`${visitPath}/close`)
        .set(headers)
        .send({
          version: active.body.version,
          resultSummary: "Repair complete",
          pickupName: "Driver",
        })
        .expect(200);
      expect(closed.body.status).toBe("closed");
      const afterClosure = await api
        .post(restore)
        .set(reader)
        .send({ version: "4" })
        .expect(409);
      const stillDeleted = await api.get(trashed).set(reader).expect(200);
      expect(stillDeleted.body.version).toBe("4");
      await api
        .get(`${timeline}/${afterClosure.headers["x-request-id"]}`)
        .set(reader)
        .expect(404);
    } finally {
      if (app) await app.close();
      for (const file of await readdir(root)) await unlink(join(root, file));
      await rmdir(root);
    }
  });

  it("refuses a revoked authenticated session before writing", async () => {
    const hash = hashes.get(f.b.actor)!;
    await f.owner.query(
      "UPDATE auth_session SET revoked_at=now(),updated_at=now(),updated_by=$1 WHERE access_token_hash=$2",
      [f.system, hash],
    );
    const write = jest.fn();
    expect(
      (
        await catalog(f.b).createOrReplay(
          foreignVisit,
          randomUUID(),
          record(f.b),
          write,
        )
      ).outcome,
    ).toBe("rolledBack");
    expect(write).not.toHaveBeenCalled();
  });

  it("upgrades existing media links without changing their identity or asset", async () => {
    const migration = new VisitMediaUploadKey1800000000022();
    const links = () =>
      f.owner.query(
        "SELECT id, visit_id, asset_id FROM visit_media ORDER BY id",
      );
    const before = await links();
    expect(before.length).toBeGreaterThan(0);
    await f.owner.startTransaction();
    try {
      await migration.down(f.owner);
      expect(await links()).toEqual(before);
      await migration.up(f.owner);
      expect(await links()).toEqual(before);
      expect(
        await f.owner.query(
          "SELECT id FROM visit_media WHERE upload_key IS NOT NULL",
        ),
      ).toEqual([]);
    } finally {
      // This historical-compatibility exercise must not erase fixture keys.
      await f.owner.rollbackTransaction();
    }
  });
});
