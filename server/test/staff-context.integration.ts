import "reflect-metadata";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "pg";
import { DataSource } from "typeorm";
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";
import { hashPassword } from "../src/domain/staff-auth/password";
import { tokenHash } from "../src/domain/staff-auth/password";
import { StaffAuthService } from "../src/application/staff-auth/service";
import { StaffContextService } from "../src/application/staff-context/service";
import {
  OrmStaffAuthStore,
  OrmStaffAuthAudit,
} from "../src/adapters/persistence/staff-auth/orm-store";
import { OrmStaffContextStore } from "../src/adapters/persistence/staff-context/store";
import { runtimeEntities } from "../src/adapters/persistence/orm/runtime-entities";
import { ScopedDataSource } from "../src/adapters/persistence/orm/runtime-sources";
import { CustomerEntity } from "../src/adapters/persistence/orm/customer.entity";
import { getVerifiedRepository } from "../src/adapters/persistence/orm/tenant-scope";
import { withStaffContextWrite } from "../src/adapters/persistence/staff-context/write";
import { StaffAuthModule } from "../src/adapters/http/staff-auth/module";
import { StaffContextModule } from "../src/adapters/http/staff-context/module";
import { configureApp } from "../src/app";

describe("authenticated tenant and location context", () => {
  let f: TwoTenantFixture,
    authPool: Pool,
    auth: StaffAuthService,
    context: StaffContextService,
    app: INestApplication;
  let staffDb: DataSource, tenantDb: DataSource;
  let tenantSource: ScopedDataSource<"tenant">;
  const role = `context_${randomBytes(8).toString("hex")}`;
  let roleCreated = false;
  jest.setTimeout(60000);
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url) throw new Error("TEST_DATABASE_URL required");
    f = await createTwoTenantFixture(url);
    const env = {
      ...process.env,
      DATABASE_URL: url,
      PGOPTIONS: `-c search_path=${f.schema}`,
      STAFF_AUTH_DB_ROLE: role,
      STAFF_AUTH_DB_PASSWORD: "StaffTestPassword1234",
      TENANT_DB_PASSWORD: "TenantTestPassword1234",
    };
    execFileSync(
      process.execPath,
      ["dist/adapters/persistence/staff-auth/provision-staff-role.js"],
      { env, stdio: "pipe" },
    );
    roleCreated = true;
    const login = new URL(url);
    login.username = role;
    login.password = "StaffTestPassword1234";
    authPool = new Pool({
      connectionString: login.toString(),
      options: `-c search_path=${f.schema}`,
    });
    staffDb = new DataSource({
      type: "postgres",
      url: login.toString(),
      entities: [...runtimeEntities.staff],
      extra: { options: `-c search_path=${f.schema}` },
    });
    tenantDb = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities: [...runtimeEntities.tenant],
      extra: { options: `-c search_path=${f.schema}` },
    });
    await staffDb.initialize();
    await tenantDb.initialize();
    const staffSource = { role: "staff" as const, dataSource: staffDb };
    tenantSource = { role: "tenant", dataSource: tenantDb };
    auth = new StaffAuthService(
      new OrmStaffAuthStore(staffSource, role),
      new OrmStaffAuthAudit(staffSource, role, f.system),
    );
    context = new StaffContextService(
      auth,
      new OrmStaffContextStore(staffSource, role),
    );
    await f.owner.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.tenant_id',$2,false),set_config('app.request_id',$3,false),set_config('app.event_time',$4,false),set_config('app.action','fixture',false)",
      [f.system, f.a.id, randomUUID(), new Date().toISOString()],
    );
    await f.owner.query(
      "UPDATE app_user SET password_hash=$1,updated_at=now(),updated_by=$2 WHERE login_name='fixture-A'",
      [await hashPassword("ExamplePassword123!"), f.system],
    );
    const user = (
      await f.owner.query("SELECT app_user_id FROM actor WHERE id=$1", [
        f.a.actor,
      ])
    )[0].app_user_id;
    const member = (
      await f.owner.query(
        "SELECT id FROM tenant_membership WHERE tenant_id=$1 AND user_id=$2",
        [f.a.id, user],
      )
    )[0].id;
    await f.owner.query(
      "INSERT INTO membership_location (tenant_id,membership_id,location_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
      [f.a.id, member, f.a.otherLocation, f.system],
    );
    await f.owner.query("SELECT set_config('app.tenant_id',$1,false)", [
      f.b.id,
    ]);
    const second = (
      await f.owner.query(
        "INSERT INTO tenant_membership (tenant_id,user_id,display_name,status,created_at,created_by) VALUES ($1,$2,'Member','active',now(),$3) RETURNING id",
        [f.b.id, user, f.system],
      )
    )[0].id;
    await f.owner.query(
      "INSERT INTO membership_location (tenant_id,membership_id,location_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
      [f.b.id, second, f.b.location, f.system],
    );
    const module = await Test.createTestingModule({
      imports: [
        StaffAuthModule.register(auth),
        StaffContextModule.register(context),
      ],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(async () => {
    if (app) await app.close();
    if (staffDb?.isInitialized) await staffDb.destroy();
    if (tenantDb?.isInitialized) await tenantDb.destroy();
    if (authPool) await authPool.end();
    if (f) {
      if (roleCreated) {
        await f.owner.query(`DROP OWNED BY ${role}`);
        await f.owner.query(`DROP ROLE ${role}`);
      }
      await f.cleanup();
    }
  });
  const signIn = () =>
    auth.signIn("fixture-A", "ExamplePassword123!", randomUUID());

  it("applies staff context after both support migrations and preserves role boundaries", async () => {
    const rows = await f.owner.query(
      "SELECT name FROM migrations WHERE timestamp >= 1800000000011 ORDER BY timestamp",
    );
    expect(rows.map((row: { name: string }) => row.name)).toEqual([
      "SupportReadCapability1800000000011",
      "SupportLockOrder1800000000012",
      "StaffContext1800000000013",
    ]);
    const [grants] = await f.owner.query(
      `SELECT has_function_privilege($1, 'staff_context_selection(text,bigint,bigint)', 'EXECUTE') AS staff_selection,
       has_function_privilege($1, 'tenant_assert_staff_session(text)', 'EXECUTE') AS staff_guard,
       has_function_privilege($2, 'staff_context_selection(text,bigint,bigint)', 'EXECUTE') AS tenant_selection,
       has_function_privilege($2, 'tenant_assert_staff_session(text)', 'EXECUTE') AS tenant_guard`,
      [role, (await f.pool.query("SELECT current_user AS name")).rows[0].name],
    );
    expect(grants).toEqual({
      staff_selection: true,
      staff_guard: false,
      tenant_selection: false,
      tenant_guard: true,
    });
  });

  it("upgrades a schema already migrated through support lock ordering", async () => {
    const schema = `context_upgrade_${randomBytes(8).toString("hex")}`;
    const directory = join(
      process.cwd(),
      "dist/adapters/persistence/migrations",
    );
    const migrations = readdirSync(directory)
      .filter((name) => name.endsWith(".js"))
      .map((name) => join(directory, name));
    const prior = migrations.filter(
      (path) => !path.endsWith("1800000000013-StaffContext.js"),
    );
    const source = (files: string[]) =>
      new DataSource({
        type: "postgres",
        url: process.env.TEST_DATABASE_URL!,
        migrations: files,
        extra: { options: `-c search_path=${schema}` },
      });
    await f.owner.query(`CREATE SCHEMA "${schema}"`);
    let db: DataSource | undefined;
    try {
      db = source(prior);
      await db.initialize();
      await db.runMigrations();
      expect(
        (
          await db.query(
            "SELECT name FROM migrations ORDER BY timestamp DESC LIMIT 1",
          )
        )[0].name,
      ).toBe("SupportLockOrder1800000000012");
      await db.destroy();
      db = source(migrations);
      await db.initialize();
      expect(
        (await db.runMigrations()).map((migration) => migration.name),
      ).toEqual(["StaffContext1800000000013"]);
      expect(await db.runMigrations()).toEqual([]);
    } finally {
      if (db?.isInitialized) await db.destroy();
      await f.owner.query(`DROP SCHEMA "${schema}" CASCADE`);
    }
  });

  it("lists only the caller's active tenants and assigned locations", async () => {
    const session = await signIn();
    expect(
      (await context.tenants(session.accessToken)).map((x) => x.id),
    ).toEqual([f.a.id, f.b.id]);
    expect(
      (await context.locations(session.accessToken, f.a.id))
        .map((x) => x.id)
        .sort(),
    ).toEqual([f.a.location, f.a.otherLocation].sort());
    await expect(authPool.query("SELECT * FROM tenant")).rejects.toThrow();
    await expect(
      f.pool.query("SELECT staff_context_tenants('x')"),
    ).rejects.toThrow();
    const bearer = `Bearer ${session.accessToken}`;
    await request(app.getHttpServer())
      .get("/api/v1/staff/context/tenants")
      .expect(401);
    const listed = await request(app.getHttpServer())
      .get("/api/v1/staff/context/tenants")
      .set("authorization", bearer)
      .expect(200);
    expect(listed.body.items.map((x: { id: string }) => x.id)).toEqual([
      f.a.id,
      f.b.id,
    ]);
    const locations = await request(app.getHttpServer())
      .get(`/api/v1/staff/context/tenants/${f.a.id}/locations`)
      .set("authorization", bearer)
      .expect(200);
    expect(
      locations.body.items.map((x: { id: string }) => x.id).sort(),
    ).toEqual([f.a.location, f.a.otherLocation].sort());
  });

  it("resolves a permitted selection without exposing actor IDs", async () => {
    const session = await signIn();
    const selection = await context.resolve(
      session.accessToken,
      f.b.id,
      f.b.location,
    );
    expect(selection.actorId).toBe(f.a.actor);
    await expect(
      context.resolve(session.accessToken, f.b.id, f.b.otherLocation),
    ).rejects.toThrow();
    const bearer = `Bearer ${session.accessToken}`;
    const selected = await request(app.getHttpServer())
      .post("/api/v1/staff/context/selection")
      .set("authorization", bearer)
      .send({ tenantId: f.b.id, locationId: f.b.location })
      .expect(200);
    expect(selected.body).toEqual({
      tenant: { id: f.b.id, name: "B" },
      location: { id: f.b.location, name: "primary" },
    });
    expect(selected.body.actorId).toBeUndefined();
    await request(app.getHttpServer())
      .post("/api/v1/staff/context/selection")
      .set("authorization", bearer)
      .send({ tenantId: f.a.id, locationId: f.a.location, actorId: f.b.actor })
      .expect(400);
    await request(app.getHttpServer())
      .post("/api/v1/staff/context/selection")
      .set("authorization", bearer)
      .send({ tenantId: f.b.id, locationId: f.b.otherLocation })
      .expect(403);
    const doc = (
      await request(app.getHttpServer()).get("/api/v1/openapi.json").expect(200)
    ).body;
    expect(doc.paths["/api/v1/staff/context/selection"].post.security).toEqual([
      { staffAccess: [] },
    ]);
  });

  it("permits an assigned-location write and denies another location", async () => {
    const session = await signIn();
    const requestId = randomUUID();
    const customer = await withStaffContextWrite(
      context,
      tenantSource,
      session.accessToken,
      f.a.id,
      f.a.location,
      requestId,
      "customer.create",
      async (manager) => {
        // The tenant scope sets the server event time once for metadata and audit.
        const [{ event_time }] = await manager.query(
          "SELECT current_setting('app.event_time') AS event_time",
        );
        const repo = getVerifiedRepository(manager, CustomerEntity);
        const customer = await repo.save(
          repo.create({
            tenantId: f.a.id,
            kind: "person",
            firstName: "Test",
            lastName: "Person",
            phone: "1",
            status: "active",
            createdAt: new Date(event_time),
            createdBy: f.a.actor,
          }),
        );
        return customer.id;
      },
    );
    expect(customer).toMatch(/^[1-9][0-9]*$/);
    const events = await f.owner.query(
      "SELECT tenant_id,created_by,action,subject_id FROM audit_event WHERE request_id=$1 AND subject_type='customer'",
      [requestId],
    );
    expect(events).toMatchObject([
      {
        tenant_id: f.a.id,
        created_by: f.a.actor,
        action: "customer.create",
        subject_id: customer,
      },
    ]);
    await expect(
      withStaffContextWrite(
        context,
        tenantSource,
        session.accessToken,
        f.b.id,
        f.b.otherLocation,
        randomUUID(),
        "test",
        async () => null,
      ),
    ).rejects.toThrow();
  });

  it("rechecks session revocation between selection and write", async () => {
    const session = await signIn();
    const original = context.resolve.bind(context);
    jest.spyOn(context, "resolve").mockImplementationOnce(async (...args) => {
      const value = await original(...args);
      await auth.signOut(session.accessToken, randomUUID());
      return value;
    });
    await expect(
      withStaffContextWrite(
        context,
        tenantSource,
        session.accessToken,
        f.a.id,
        f.a.location,
        randomUUID(),
        "test",
        async () => null,
      ),
    ).rejects.toThrow();
    await request(app.getHttpServer())
      .get("/api/v1/staff/context/tenants")
      .set("authorization", `Bearer ${session.accessToken}`)
      .expect(401);
    jest.restoreAllMocks();
  });

  it("rejects an expired access token", async () => {
    const session = await signIn();
    await f.owner.query(
      "UPDATE auth_session SET access_expires_at=clock_timestamp()-interval '1 minute',updated_at=clock_timestamp(),updated_by=$1 WHERE access_token_hash=$2",
      [f.system, tokenHash(session.accessToken)],
    );
    await request(app.getHttpServer())
      .get("/api/v1/staff/context/tenants")
      .set("authorization", `Bearer ${session.accessToken}`)
      .expect(401);
  });

  it("rechecks expiry after a write waits for a session row lock", async () => {
    const session = await signIn();
    const hash = tokenHash(session.accessToken);
    const tenantRole = (await f.pool.query("SELECT current_user AS name"))
      .rows[0].name as string;
    const expiresAt = Date.now() + 3000;
    await f.owner.query(
      "UPDATE auth_session SET access_expires_at=$1,updated_at=clock_timestamp(),updated_by=$2 WHERE access_token_hash=$3",
      [new Date(expiresAt).toISOString(), f.system, hash],
    );
    let callbackCalled = false;
    let observedLockWait = false;
    let releaseLockReady: (() => void) | undefined;
    const lockReady = new Promise<void>((resolve) => {
      releaseLockReady = resolve;
    });
    let lockHeld = false;
    const original = context.resolve.bind(context);
    jest.spyOn(context, "resolve").mockImplementationOnce(async (...args) => {
      const selection = await original(...args);
      await f.owner.startTransaction();
      lockHeld = true;
      await f.owner.query(
        "SELECT id FROM auth_session WHERE access_token_hash=$1 FOR UPDATE",
        [hash],
      );
      releaseLockReady!();
      return selection;
    });
    const attempt = withStaffContextWrite(
      context,
      tenantSource,
      session.accessToken,
      f.a.id,
      f.a.location,
      randomUUID(),
      "test",
      async () => {
        callbackCalled = true;
      },
    ).then(
      () => true,
      () => false,
    );
    try {
      await lockReady;
      const waitUntil = Date.now() + 1500;
      while (Date.now() < waitUntil) {
        const result = await f.owner.query(
          "SELECT count(*)::integer AS count FROM pg_stat_activity WHERE wait_event_type='Lock' AND usename=$1 AND pid<>pg_backend_pid()",
          [tenantRole],
        );
        if (result[0].count > 0) {
          observedLockWait = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      if (observedLockWait) {
        await new Promise((resolve) =>
          setTimeout(resolve, Math.max(0, expiresAt - Date.now() + 100)),
        );
      }
    } finally {
      if (lockHeld) await f.owner.rollbackTransaction();
      jest.restoreAllMocks();
    }
    expect(observedLockWait).toBe(true);
    expect(await attempt).toBe(false);
    expect(callbackCalled).toBe(false);
  });

  it("rejects revoked or inactive location grants immediately", async () => {
    const session = await signIn();
    const bearer = `Bearer ${session.accessToken}`;
    await f.owner.query("SELECT set_config('app.tenant_id',$1,false)", [
      f.b.id,
    ]);
    await f.owner.query(
      "UPDATE membership_location SET deleted_at=now(),deleted_by=$1,updated_at=now(),updated_by=$1 WHERE tenant_id=$2 AND location_id=$3 AND membership_id=(SELECT id FROM tenant_membership WHERE tenant_id=$2 AND user_id=(SELECT app_user_id FROM actor WHERE id=$4))",
      [f.system, f.b.id, f.b.location, f.a.actor],
    );
    await request(app.getHttpServer())
      .post("/api/v1/staff/context/selection")
      .set("authorization", bearer)
      .send({ tenantId: f.b.id, locationId: f.b.location })
      .expect(403);
    expect(await context.locations(session.accessToken, f.b.id)).toEqual([]);
    await f.owner.query("SELECT set_config('app.tenant_id',$1,false)", [
      f.a.id,
    ]);
    await f.owner.query(
      "UPDATE location SET status='inactive',updated_at=now(),updated_by=$1 WHERE id=$2",
      [f.system, f.a.otherLocation],
    );
    await expect(
      context.resolve(session.accessToken, f.a.id, f.a.otherLocation),
    ).rejects.toThrow();
  });
});
