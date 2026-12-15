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
import { withStaffContextRead } from "../src/adapters/persistence/staff-context/read";
import { StaffAuthModule } from "../src/adapters/http/staff-auth/module";
import { StaffContextModule } from "../src/adapters/http/staff-context/module";
import { TenantUsersModule } from "../src/adapters/http/tenant-users/module";
import { TenantAdministrationModule } from "../src/adapters/http/tenant-administration/module";
import { TenantAdministrationService } from "../src/application/tenant-administration/service";
import { ScopedRolesLocations } from "../src/adapters/persistence/tenant-administration/scoped-roles-locations";
import { TenantUsersService } from "../src/application/tenant-users/service";
import { OrmTenantUsers } from "../src/adapters/persistence/tenant-users/tenant-users.repository";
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
        TenantUsersModule.register(
          new TenantUsersService(new OrmTenantUsers(context, tenantSource)),
        ),
        TenantAdministrationModule.register(
          new TenantAdministrationService(
            new ScopedRolesLocations(context, tenantSource),
          ),
        ),
      ],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, "127.0.0.1");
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

  describe("administration routes with a valid unprivileged session", () => {
    const base = "/api/v1/staff";
    type Target = "location" | "role" | "settings" | "member";
    const cases: {
      method: "get" | "patch" | "post" | "put";
      path: string;
      body?: Record<string, unknown>;
      versionOf?: Target;
    }[] = [
      { method: "get", path: "/administration/roles/catalog" },
      { method: "get", path: "/administration/roles/:role/permissions" },
      { method: "get", path: "/users/options" },
      { method: "get", path: "/users/:member" },
      {
        method: "patch",
        path: "/administration/locations/:location",
        versionOf: "location",
        body: { name: "Restricted location edit", status: "active" },
      },
      {
        method: "patch",
        path: "/administration/roles/:role",
        versionOf: "role",
        body: { name: "Restricted role edit", status: "active" },
      },
      {
        method: "patch",
        path: "/administration/settings",
        versionOf: "settings",
        body: { name: "Restricted settings edit", defaultLocale: "en" },
      },
      {
        method: "post",
        path: "/administration/locations",
        body: { name: "Restricted new location" },
      },
      {
        method: "post",
        path: "/users",
        body: { login: "ge401-denied-user", displayName: "Denied user" },
      },
      {
        method: "post",
        path: "/users/:member/credentials",
        versionOf: "member",
      },
      {
        method: "put",
        path: "/administration/roles/:role/permissions/customer.read",
        versionOf: "role",
        body: { granted: true },
      },
      {
        method: "put",
        path: "/users/:member/assignments/location/:location",
        versionOf: "member",
        body: { granted: true },
      },
    ];
    let limitedHeaders: Record<string, string>;
    let targets: Record<Target, { id: string; version: string }>;

    beforeAll(async () => {
      const server = request(app.getHttpServer());
      const admin = await signIn();
      const adminHeaders = {
        authorization: `Bearer ${admin.accessToken}`,
        "X-Tenant-Id": f.a.id,
        "X-Location-Id": f.a.location,
      };
      const login = "ge401-limited-staff";
      const limited = await server
        .post(`${base}/users`)
        .set(adminHeaders)
        .send({ login, displayName: "Limited staff" })
        .expect(200);
      await server
        .put(
          `${base}/users/${limited.body.id}/assignments/location/${f.a.location}`,
        )
        .set(adminHeaders)
        .send({ version: "1", granted: true })
        .expect(200);
      const initial = await server
        .post(`${base}/sessions/sign-in`)
        .send({ loginName: login, password: limited.body.temporaryPassword })
        .expect(200);
      const session = await server
        .post(`${base}/sessions/password`)
        .set("authorization", `Bearer ${initial.body.accessToken}`)
        .send({ newPassword: "LimitedStaffPassword123!" })
        .expect(200);
      limitedHeaders = {
        ...adminHeaders,
        authorization: `Bearer ${session.body.accessToken}`,
      };
      await server
        .get(`${base}/administration/access`)
        .set(limitedHeaders)
        .expect(200, { items: [] });

      const location = await server
        .get(`${base}/administration/locations/${f.a.location}`)
        .set(adminHeaders)
        .expect(200);
      const role = await server
        .get(`${base}/administration/roles/${f.a.customRole}`)
        .set(adminHeaders)
        .expect(200);
      const settings = await server
        .get(`${base}/administration/settings`)
        .set(adminHeaders)
        .expect(200);
      const createdMember = await server
        .post(`${base}/users`)
        .set(adminHeaders)
        .send({ login: "ge401-access-target", displayName: "Access target" })
        .expect(200);
      const member = await server
        .get(`${base}/users/${createdMember.body.id}`)
        .set(adminHeaders)
        .expect(200);
      targets = {
        location: location.body,
        role: role.body,
        settings: settings.body,
        member: member.body,
      };
    });

    it.each(cases)(
      "denies $method $path",
      async ({ method, path, body, versionOf }) => {
        const endpoint = path
          .replaceAll(":location", targets.location.id)
          .replaceAll(":role", targets.role.id)
          .replaceAll(":member", targets.member.id);
        const server = request(app.getHttpServer());
        const call = server[method](`${base}${endpoint}`).set(limitedHeaders);
        if (body || versionOf) {
          call.send({
            ...body,
            ...(versionOf && { version: targets[versionOf].version }),
          });
        }
        await call.expect(403);
      },
    );
  });

  it("provisions a single-tenant user, assigns access, and resets credentials without exposing hashes", async () => {
    const session = await signIn();
    const headers = {
      Authorization: `Bearer ${session.accessToken}`,
      "X-Tenant-Id": f.a.id,
      "X-Location-Id": f.a.location,
    };
    await expect(f.pool.query("SELECT * FROM app_user")).rejects.toThrow();
    await expect(
      authPool.query("SELECT tenant_create_user('x','x',now(),'x')"),
    ).rejects.toThrow();
    await expect(
      authPool.query("SELECT tenant_reset_user_password(1,'x',now())"),
    ).rejects.toThrow();
    const created = await request(app.getHttpServer())
      .post("/api/v1/staff/users")
      .set(headers)
      .send({ login: "new-tenant-user", displayName: "New user" })
      .expect(200);
    const options = await request(app.getHttpServer())
      .get("/api/v1/staff/users/options")
      .set(headers)
      .expect(200);
    expect(
      options.body.roles.some(
        (role: { name: string }) => role.name === "Tenant Admin",
      ),
    ).toBe(true);
    expect(
      options.body.locations.some(
        (location: { id: string }) => location.id === f.a.location,
      ),
    ).toBe(true);
    const page = await request(app.getHttpServer())
      .get("/api/v1/staff/users?limit=1&offset=0")
      .set(headers)
      .expect(200);
    const nextPage = await request(app.getHttpServer())
      .get("/api/v1/staff/users?limit=1&offset=1")
      .set(headers)
      .expect(200);
    expect(page.body.items[0].id).not.toBe(nextPage.body.items[0].id);
    await request(app.getHttpServer())
      .get("/api/v1/staff/users?limit=01")
      .set(headers)
      .expect(400);
    expect(created.body.temporaryPassword).toHaveLength(43);
    const id = created.body.id as string;
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/staff/users/${id}`)
      .set(headers)
      .expect(200);
    expect(detail.body).toMatchObject({
      roleIds: [],
      locationIds: [],
      version: "1",
    });
    const assignment = await request(app.getHttpServer())
      .put(`/api/v1/staff/users/${id}/assignments/location/${f.a.location}`)
      .set(headers)
      .send({ version: "1", granted: true })
      .expect(200);
    const grantEvents = await f.owner.query(
      "SELECT action,created_by FROM audit_event WHERE request_id=$1 AND subject_type='membership_location'",
      [assignment.headers["x-request-id"]],
    );
    expect(grantEvents).toMatchObject([
      { action: "grant.assign", created_by: f.a.actor },
    ]);
    const updated = await request(app.getHttpServer())
      .get(`/api/v1/staff/users/${id}`)
      .set(headers)
      .expect(200);
    expect(updated.body).toMatchObject({
      locationIds: [f.a.location],
      version: "2",
    });
    const newSession = await auth.signIn(
      "new-tenant-user",
      created.body.temporaryPassword,
      randomUUID(),
    );
    expect(newSession.mustChangePassword).toBe(true);
    const reset = await request(app.getHttpServer())
      .post(`/api/v1/staff/users/${id}/credentials`)
      .set(headers)
      .send({ version: "2" })
      .expect(200);
    expect(reset.body.temporaryPassword).not.toEqual(
      created.body.temporaryPassword,
    );
    await expect(auth.current(newSession.accessToken, false)).rejects.toThrow();
    await f.owner.query(
      "UPDATE app_user SET temp_password_expires_at=now()-interval '1 minute',updated_at=now(),updated_by=$1 WHERE login_name=$2",
      [f.system, "new-tenant-user"],
    );
    await expect(
      auth.signIn(
        "new-tenant-user",
        reset.body.temporaryPassword,
        randomUUID(),
      ),
    ).rejects.toMatchObject({ kind: "expired" });
    const duplicate = await request(app.getHttpServer())
      .post("/api/v1/staff/users")
      .set(headers)
      .send({ login: "new-tenant-user", displayName: "New user" })
      .expect(409);
    expect(JSON.stringify(duplicate.body)).not.toContain("new-tenant-user");
    const audit = await f.owner.query(
      "SELECT before_data,after_data FROM audit_event WHERE request_id=$1",
      [reset.headers["x-request-id"]],
    );
    expect(JSON.stringify(audit)).not.toContain(reset.body.temporaryPassword);
    expect(JSON.stringify(audit)).not.toContain("password_hash");
    const shared = (
      await f.owner.query(
        "SELECT m.id,m.version FROM tenant_membership m JOIN actor a ON a.app_user_id=m.user_id WHERE a.id=$1 AND m.tenant_id=$2",
        [f.a.actor, f.a.id],
      )
    )[0];
    await request(app.getHttpServer())
      .post(`/api/v1/staff/users/${shared.id}/credentials`)
      .set(headers)
      .send({ version: shared.version })
      .expect(409);
    const role = (
      await f.owner.query(
        "SELECT id FROM tenant_role WHERE tenant_id=$1 AND protected_admin",
        [f.a.id],
      )
    )[0].id;
    await request(app.getHttpServer())
      .put(`/api/v1/staff/users/${shared.id}/assignments/role/${role}`)
      .set(headers)
      .send({ version: shared.version, granted: false })
      .expect(409);
  });

  it("lists only tenant memberships and rejects last-admin deactivation", async () => {
    const session = await signIn();
    const headers = {
      Authorization: `Bearer ${session.accessToken}`,
      "X-Tenant-Id": f.a.id,
      "X-Location-Id": f.a.location,
    };
    const listed = await request(app.getHttpServer())
      .get("/api/v1/staff/users")
      .set(headers)
      .expect(200);
    await request(app.getHttpServer()).get("/api/v1/staff/users").expect(401);
    await request(app.getHttpServer())
      .get("/api/v1/staff/users")
      .set({ ...headers, "X-Tenant-Id": f.b.id, "X-Location-Id": f.b.location })
      .expect(403);
    await request(app.getHttpServer())
      .patch("/api/v1/staff/users/01")
      .set(headers)
      .send({ version: "1", displayName: "Name", status: "active" })
      .expect(400);
    await request(app.getHttpServer())
      .patch("/api/v1/staff/users/1")
      .set(headers)
      .send({
        version: "1",
        displayName: "Name",
        status: "active",
        actorId: "1",
      })
      .expect(400);
    const otherMember = (
      await f.owner.query(
        "SELECT id FROM tenant_membership WHERE tenant_id=$1 ORDER BY id LIMIT 1",
        [f.b.id],
      )
    )[0].id;
    await request(app.getHttpServer())
      .patch(`/api/v1/staff/users/${otherMember}`)
      .set(headers)
      .send({ version: "1", displayName: "Name", status: "active" })
      .expect(404);
    expect(listed.body.items.length).toBeGreaterThan(0);
    expect(JSON.stringify(listed.body)).not.toContain("password");
    const member = (
      await f.owner.query(
        "SELECT m.id FROM tenant_membership m JOIN actor a ON a.app_user_id=m.user_id WHERE a.id=$1 AND m.tenant_id=$2",
        [f.a.actor, f.a.id],
      )
    )[0].id;
    const admin = listed.body.items.find(
      (item: { id: string }) => item.id === member,
    );
    expect(admin).toBeDefined();
    const reader = listed.body.items.find(
      (item: { displayName: string }) => item.displayName === "Reader",
    );
    expect(reader).toBeDefined();
    const changed = await request(app.getHttpServer())
      .patch(`/api/v1/staff/users/${reader.id}`)
      .set(headers)
      .send({
        version: reader.version,
        displayName: "Reader updated",
        status: "inactive",
      })
      .expect(200);
    expect(changed.body).toMatchObject({
      displayName: "Reader updated",
      status: "inactive",
    });
    const events = await f.owner.query(
      "SELECT action FROM audit_event WHERE tenant_id=$1 AND subject_id=$2 AND action='user.membership.update'",
      [f.a.id, reader.id],
    );
    expect(events.length).toBeGreaterThan(0);
    await request(app.getHttpServer())
      .patch(`/api/v1/staff/users/${member}`)
      .set(headers)
      .send({
        version: admin.version,
        displayName: admin.displayName,
        status: "inactive",
      })
      .expect(409);
    await request(app.getHttpServer())
      .patch(`/api/v1/staff/users/${member}`)
      .set(headers)
      .send({
        version: "999",
        displayName: admin.displayName,
        status: "active",
      })
      .expect(409);
  });

  it("rechecks the selected session inside a read-only tenant transaction", async () => {
    const session = await signIn();
    const run = (service: StaffContextService) =>
      withStaffContextRead(
        service,
        tenantSource,
        session.accessToken,
        f.a.id,
        f.a.location,
        randomUUID(),
        async (manager) => {
          const [setting] = await manager.query("SHOW transaction_read_only");
          return setting.transaction_read_only;
        },
      );
    expect(await run(context)).toBe("on");
    const selection = await context.resolve(
      session.accessToken,
      f.a.id,
      f.a.location,
    );
    await f.owner.query(
      "UPDATE auth_session SET revoked_at=now(),updated_at=now(),updated_by=$1 WHERE access_token_hash=$2",
      [f.system, tokenHash(session.accessToken)],
    );
    const resolve = jest.spyOn(context, "resolve").mockResolvedValue(selection);
    try {
      await expect(run(context)).rejects.toThrow();
    } finally {
      resolve.mockRestore();
    }
  });

  it("applies staff context after both support migrations and preserves role boundaries", async () => {
    const rows = await f.owner.query(
      "SELECT name FROM migrations WHERE timestamp >= 1800000000011 ORDER BY timestamp",
    );
    expect(rows.map((row: { name: string }) => row.name)).toEqual([
      "SupportReadCapability1800000000011",
      "SupportLockOrder1800000000012",
      "StaffContext1800000000013",
      "StaffContextRead1800000000014",
      "TenantUserAdministration1800000000015",
      "TenantSettings1800000000016",
      "PlatformTenantDirectory1800000000019",
      "SupportLifecycle1800000000021",
      "VisitMediaUploadKey1800000000022",
    ]);
    const [grants] = await f.owner.query(
      `SELECT has_function_privilege($1, 'staff_context_selection(text,bigint,bigint)', 'EXECUTE') AS staff_selection,
       has_function_privilege($1, 'tenant_assert_staff_session(text)', 'EXECUTE') AS staff_guard,
       has_function_privilege($1, 'tenant_staff_read_allowed(text,bigint)', 'EXECUTE') AS staff_read,
       has_function_privilege($2, 'staff_context_selection(text,bigint,bigint)', 'EXECUTE') AS tenant_selection,
       has_function_privilege($2, 'tenant_assert_staff_session(text)', 'EXECUTE') AS tenant_guard,
       has_function_privilege($2, 'tenant_staff_read_allowed(text,bigint)', 'EXECUTE') AS tenant_read`,
      [role, (await f.pool.query("SELECT current_user AS name")).rows[0].name],
    );
    expect(grants).toEqual({
      staff_selection: true,
      staff_guard: false,
      staff_read: false,
      tenant_selection: false,
      tenant_guard: true,
      tenant_read: true,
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
      (path) =>
        !path.endsWith("1800000000013-StaffContext.js") &&
        !path.endsWith("1800000000014-StaffContextRead.js") &&
        !path.endsWith("1800000000015-TenantUserAdministration.js") &&
        !path.endsWith("1800000000016-TenantSettings.js") &&
        !path.endsWith("1800000000019-PlatformTenantDirectory.js") &&
        !path.endsWith("1800000000021-SupportLifecycle.js") &&
        !path.endsWith("1800000000022-VisitMediaUploadKey.js"),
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
      ).toEqual([
        "StaffContext1800000000013",
        "StaffContextRead1800000000014",
        "TenantUserAdministration1800000000015",
        "TenantSettings1800000000016",
        "PlatformTenantDirectory1800000000019",
        "SupportLifecycle1800000000021",
        "VisitMediaUploadKey1800000000022",
      ]);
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
    for (const [path, method] of [
      ["/api/v1/staff/users", "get"],
      ["/api/v1/staff/users", "post"],
      ["/api/v1/staff/users/{id}", "get"],
      ["/api/v1/staff/users/{id}", "patch"],
      ["/api/v1/staff/users/{id}/credentials", "post"],
      ["/api/v1/staff/users/{id}/assignments/{kind}/{targetId}", "put"],
    ])
      expect(doc.paths[path][method].security).toEqual([{ staffAccess: [] }]);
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

  it("administers roles, grants, locations and settings through authenticated scoped HTTP", async () => {
    const session = await signIn();
    const headers = {
      Authorization: `Bearer ${session.accessToken}`,
      "X-Tenant-Id": f.a.id,
      "X-Location-Id": f.a.location,
    };
    const base = "/api/v1/staff/administration";
    const server = request(app.getHttpServer());
    const access = await server.get(`${base}/access`).set(headers).expect(200);
    expect(access.body.items).toEqual(
      expect.arrayContaining([
        "role.manage",
        "location.manage",
        "tenant.settings",
      ]),
    );
    const catalog = await server
      .get(`${base}/roles/catalog`)
      .set(headers)
      .expect(200);
    expect(catalog.body.items).toEqual(access.body.items);
    const roles = await server.get(`${base}/roles`).set(headers).expect(200);
    const admin = roles.body.items.find(
      (row: { protectedAdmin: boolean }) => row.protectedAdmin,
    );
    expect(admin).toBeDefined();
    const deniedDeletion = await server
      .post(`${base}/roles/${admin.id}/delete`)
      .set(headers)
      .send({ version: admin.version })
      .expect(409);
    const currentRoles = await server
      .get(`${base}/roles`)
      .set(headers)
      .expect(200);
    expect(currentRoles.body.items).toContainEqual(admin);
    expect(
      await f.owner.query("SELECT id FROM audit_event WHERE request_id=$1", [
        deniedDeletion.headers["x-request-id"],
      ]),
    ).toEqual([]);
    await server
      .patch(`${base}/roles/${admin.id}`)
      .set(headers)
      .send({
        version: admin.version,
        name: "Disabled admin",
        status: "inactive",
      })
      .expect(409);
    await server
      .put(`${base}/roles/${admin.id}/permissions/role.manage`)
      .set(headers)
      .send({ version: admin.version, granted: false })
      .expect(409);
    const created = await server
      .post(`${base}/roles`)
      .set(headers)
      .send({ name: "Administration test role" })
      .expect(200);
    const rolePath = `${base}/roles/${created.body.id}`;
    const updated = await server
      .patch(rolePath)
      .set(headers)
      .send({
        version: created.body.version,
        name: "Renamed test role",
        status: "active",
      })
      .expect(200);
    await server
      .patch(rolePath)
      .set(headers)
      .send({
        version: created.body.version,
        name: "Stale rename",
        status: "active",
      })
      .expect(409);
    const grantPath = `${rolePath}/permissions/customer.read`;
    const grant = await server
      .put(grantPath)
      .set(headers)
      .send({ version: updated.body.version, granted: true })
      .expect(200);
    const [firstGrant] = await f.owner.query(
      "SELECT id FROM role_permission WHERE role_id=$1 AND permission_key='customer.read'",
      [created.body.id],
    );
    const grantedRole = await server.get(rolePath).set(headers).expect(200);
    await server
      .get(`${rolePath}/permissions`)
      .set(headers)
      .expect(200, { items: ["customer.read"] });
    await server
      .put(grantPath)
      .set(headers)
      .send({ version: grantedRole.body.version, granted: false })
      .expect(200);
    await server
      .get(`${rolePath}/permissions`)
      .set(headers)
      .expect(200, { items: [] });
    const revokedRole = await server.get(rolePath).set(headers).expect(200);
    await server
      .put(grantPath)
      .set(headers)
      .send({ version: revokedRole.body.version, granted: true })
      .expect(200);
    const grantRows = await f.owner.query(
      "SELECT id,deleted_at FROM role_permission WHERE role_id=$1 AND permission_key='customer.read'",
      [created.body.id],
    );
    expect(grantRows).toEqual([{ id: firstGrant.id, deleted_at: null }]);
    expect(
      await f.owner.query(
        "SELECT created_by FROM audit_event WHERE request_id=$1 AND subject_type='role_permission'",
        [grant.headers["x-request-id"]],
      ),
    ).toEqual([{ created_by: f.a.actor }]);

    const foreignRole = await server
      .get(`${base}/roles/${f.b.customRole}`)
      .set(headers)
      .expect(404);
    expect(foreignRole.body).not.toHaveProperty("name");
    const otherHeaders = {
      ...headers,
      "X-Tenant-Id": f.b.id,
      "X-Location-Id": f.b.location,
    };
    await server
      .get(`${base}/access`)
      .set(otherHeaders)
      .expect(200, { items: [] });
    for (const path of ["roles", "locations", "settings"]) {
      await server.get(`${base}/${path}`).set(otherHeaders).expect(403);
    }
    await server
      .post(`${base}/roles`)
      .set(otherHeaders)
      .send({ name: "Denied role" })
      .expect(403);

    const locations = await server
      .get(`${base}/locations`)
      .set(headers)
      .expect(200);
    expect(
      locations.body.items.map((row: { id: string }) => row.id),
    ).not.toContain(f.b.location);
    await server
      .get(`${base}/locations/${f.b.location}`)
      .set(headers)
      .expect(404);
    const newLocation = await server
      .post(`${base}/locations`)
      .set(headers)
      .send({ name: "New branch" })
      .expect(200);
    await server
      .get(`${base}/locations/${newLocation.body.id}`)
      .set(headers)
      .expect(200, newLocation.body);
    await server
      .patch(`${base}/locations/${newLocation.body.id}`)
      .set(headers)
      .send({
        version: newLocation.body.version,
        name: "Former branch",
        status: "inactive",
      })
      .expect(200);
    await server
      .patch(`${base}/locations/${newLocation.body.id}`)
      .set(headers)
      .send({
        version: newLocation.body.version,
        name: "Stale",
        status: "active",
      })
      .expect(409);

    const settings = await server
      .get(`${base}/settings`)
      .set(headers)
      .expect(200);
    const changed = await server
      .patch(`${base}/settings`)
      .set(headers)
      .send({
        version: settings.body.version,
        name: "Updated tenant",
        defaultLocale: "es",
      })
      .expect(200);
    expect(changed.body).toMatchObject({
      id: f.a.id,
      name: "Updated tenant",
      defaultLocale: "es",
      status: "active",
    });
    await server
      .patch(`${base}/settings`)
      .set(headers)
      .send({
        version: settings.body.version,
        name: "Stale",
        defaultLocale: "tr",
      })
      .expect(409);
    await server
      .patch(`${base}/settings`)
      .set(headers)
      .send({
        version: changed.body.version,
        name: settings.body.name,
        defaultLocale: settings.body.defaultLocale,
      })
      .expect(200);
  });

  it("restores only eligible nonprotected roles and keeps the sole administrator and revoked assignments intact", async () => {
    const session = await signIn();
    const headers = {
      Authorization: `Bearer ${session.accessToken}`,
      "X-Tenant-Id": f.a.id,
      "X-Location-Id": f.a.location,
    };
    const otherHeaders = {
      ...headers,
      "X-Tenant-Id": f.b.id,
      "X-Location-Id": f.b.location,
    };
    const server = request(app.getHttpServer());
    const base = "/api/v1/staff/administration";
    const roles = `${base}/roles`;
    const trash = "/api/v1/trash/roles";
    const [admin] = await f.owner.query(
      `SELECT m.id AS membership, m.version AS membership_version, r.id AS role, r.version AS role_version
       FROM tenant_role r JOIN membership_role mr
         ON mr.tenant_id=r.tenant_id AND mr.role_id=r.id AND mr.deleted_at IS NULL
       JOIN tenant_membership m ON m.tenant_id=mr.tenant_id AND m.id=mr.membership_id
       WHERE r.tenant_id=$1 AND r.protected_admin AND m.status='active'`,
      [f.a.id],
    );
    const readAdmin = () =>
      f.owner.query(
        `SELECT g.membership_id, r.version, r.deleted_at
       FROM tenant_role r JOIN membership_role g ON g.tenant_id=r.tenant_id AND g.role_id=r.id
       JOIN tenant_membership m ON m.tenant_id=g.tenant_id AND m.id=g.membership_id
       JOIN app_user u ON u.id=m.user_id
       WHERE r.tenant_id=$1 AND r.protected_admin AND r.status='active'
         AND g.deleted_at IS NULL AND m.status='active' AND u.status='active'`,
        [f.a.id],
      );
    expect(await readAdmin()).toEqual([
      {
        membership_id: admin.membership,
        version: admin.role_version,
        deleted_at: null,
      },
    ]);
    await server
      .post(`${roles}/${admin.role}/delete`)
      .set(headers)
      .send({ version: admin.role_version })
      .expect(409);
    await server.get(`${trash}/${admin.role}`).set(headers).expect(404);
    await server
      .post(`${trash}/${admin.role}/restore`)
      .set(headers)
      .send({ version: admin.role_version })
      .expect(409);

    const name = "Trash lifecycle role";
    const { body: created } = await server
      .post(roles)
      .set(headers)
      .send({ name })
      .expect(200);
    const normal = `${roles}/${created.id}`;
    const remove = `${normal}/delete`;
    const detail = `${trash}/${created.id}`;
    const restore = `${detail}/restore`;
    await server.get(trash).expect(401);
    await server.get(detail).expect(401);
    await server.post(remove).send({ version: "1" }).expect(401);
    await server.post(restore).send({ version: "2" }).expect(401);
    await server
      .post(remove)
      .set(otherHeaders)
      .send({ version: "1" })
      .expect(403);
    await server.get(trash).set(otherHeaders).expect(403);
    const [otherMembership] = await f.owner.query(
      `SELECT m.id FROM tenant_membership m JOIN actor a ON a.app_user_id=m.user_id
       WHERE a.id=$1 AND m.tenant_id=$2`,
      [f.a.actor, f.b.id],
    );
    await f.owner.query("SELECT set_config('app.tenant_id',$1,false)", [
      f.b.id,
    ]);
    await f.owner.query(
      `INSERT INTO membership_role (tenant_id,membership_id,role_id,created_at,created_by)
       VALUES ($1,$2,$3,now(),$4)`,
      [f.b.id, otherMembership.id, f.b.customRole, f.system],
    );
    const otherGrant = (key: string) =>
      f.owner.query(
        "INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [f.b.id, f.b.customRole, key, f.system],
      );
    await otherGrant("role.manage");
    await server.get(trash).set(otherHeaders).expect(403);
    await otherGrant("trash.read");
    await server.get(trash).set(otherHeaders).expect(200, { items: [] });
    await server.get(detail).set(otherHeaders).expect(404);
    await server
      .post(restore)
      .set(otherHeaders)
      .send({ version: "2" })
      .expect(403);
    await otherGrant("trash.restore");
    await server
      .post(restore)
      .set(otherHeaders)
      .send({ version: "2" })
      .expect(404);
    await server
      .post(remove)
      .set(otherHeaders)
      .send({ version: "1" })
      .expect(404);

    await server
      .put(`${normal}/permissions/customer.read`)
      .set(headers)
      .send({ version: "1", granted: true })
      .expect(200);
    const assignment = `/api/v1/staff/users/${admin.membership}/assignments/role/${created.id}`;
    await server
      .put(assignment)
      .set(headers)
      .send({ version: admin.membership_version, granted: true })
      .expect(200);
    await server.post(remove).set(headers).send({ version: "2" }).expect(409);
    const member = await server
      .get(`/api/v1/staff/users/${admin.membership}`)
      .set(headers)
      .expect(200);
    await server
      .put(assignment)
      .set(headers)
      .send({ version: member.body.version, granted: false })
      .expect(200);
    const assignmentHistory = () =>
      f.owner.query(
        "SELECT id,deleted_at,deleted_by FROM membership_role WHERE tenant_id=$1 AND role_id=$2",
        [f.a.id, created.id],
      );
    const revoked = await assignmentHistory();
    expect(revoked).toEqual([
      {
        id: expect.any(String),
        deleted_at: expect.any(Date),
        deleted_by: f.a.actor,
      },
    ]);
    await server.post(remove).set(headers).send({ version: 2 }).expect(400);
    await server.post(remove).set(headers).send({ version: "1" }).expect(409);
    const deleted = await server
      .post(remove)
      .set(headers)
      .send({ version: "2" })
      .expect(200, { id: created.id, version: "3" });
    await server.get(normal).set(headers).expect(404);
    const entry = await server.get(detail).set(headers).expect(200);
    expect(entry.body).toMatchObject({
      id: created.id,
      name,
      version: "3",
      protectedAdmin: false,
      deletedAt: expect.stringMatching(/Z$/),
      deletedBy: f.a.actor,
    });
    await server
      .get(`${trash}?limit=1`)
      .set(headers)
      .expect(200, { items: [entry.body] });
    await server
      .get(`${trash}?limit=1&offset=1`)
      .set(headers)
      .expect(200, { items: [] });
    await server.get(`${trash}?limit=0`).set(headers).expect(400);
    await server.get(`${trash}/01`).set(headers).expect(400);
    await server.post(restore).set(headers).send({ version: "2" }).expect(409);

    const replacement = await server
      .post(roles)
      .set(headers)
      .send({ name })
      .expect(200);
    const conflict = await server
      .post(restore)
      .set(headers)
      .send({ version: "3" })
      .expect(409);
    await server.get(detail).set(headers).expect(200, entry.body);
    expect(
      await f.owner.query(
        "SELECT id FROM audit_event WHERE tenant_id=$1 AND request_id=$2",
        [f.a.id, conflict.headers["x-request-id"]],
      ),
    ).toEqual([]);
    await server
      .post(`${roles}/${replacement.body.id}/delete`)
      .set(headers)
      .send({ version: "1" })
      .expect(200);
    const responses = await Promise.all(
      [1, 2].map(() =>
        server.post(restore).set(headers).send({ version: "3" }),
      ),
    );
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    const restored = responses.find(({ status }) => status === 200)!;
    expect(restored.body).toEqual({ id: created.id, version: "4" });
    await server.get(detail).set(headers).expect(404);
    await server
      .get(`${normal}/permissions`)
      .set(headers)
      .expect(200, { items: ["customer.read"] });
    expect(await assignmentHistory()).toEqual(revoked);
    expect(await readAdmin()).toEqual([
      {
        membership_id: admin.membership,
        version: admin.role_version,
        deleted_at: null,
      },
    ]);
    const events = await f.owner.query(
      `SELECT action, created_by, request_id, before_data, after_data FROM audit_event
       WHERE tenant_id=$1 AND subject_type='tenant_role' AND subject_id=$2 AND action IN ('delete','restore') ORDER BY id`,
      [f.a.id, created.id],
    );
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      action: "delete",
      created_by: f.a.actor,
      request_id: deleted.headers["x-request-id"],
      before_data: { deleted_at: null },
      after_data: { deleted_at: expect.any(String) },
    });
    expect(events[1]).toMatchObject({
      action: "restore",
      created_by: f.a.actor,
      request_id: restored.headers["x-request-id"],
      before_data: { deleted_at: expect.any(String) },
      after_data: { deleted_at: null, deleted_by: null },
    });
    const { body: spec } = await server.get("/api/v1/openapi.json").expect(200);
    expect(
      spec.paths[`${roles}/{id}/delete`].post.responses["200"],
    ).toBeDefined();
    expect(spec.paths[trash].get.responses["200"].content).toBeDefined();
    expect(spec.paths[`${trash}/{id}`].get.responses["404"]).toBeDefined();
    expect(
      spec.paths[`${trash}/{id}/restore`].post.responses["409"],
    ).toBeDefined();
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

  it("preserves an administrator when concurrent removals race", async () => {
    const session = await signIn();
    const headers = {
      Authorization: `Bearer ${session.accessToken}`,
      "X-Tenant-Id": f.a.id,
      "X-Location-Id": f.a.location,
    };
    const created = await request(app.getHttpServer())
      .post("/api/v1/staff/users")
      .set(headers)
      .send({ login: "second-admin", displayName: "Second admin" })
      .expect(200);
    const role = (
      await f.owner.query(
        "SELECT id FROM tenant_role WHERE tenant_id=$1 AND protected_admin",
        [f.a.id],
      )
    )[0].id;
    const first = (
      await f.owner.query(
        "SELECT m.id,m.version FROM tenant_membership m JOIN actor a ON a.app_user_id=m.user_id WHERE a.id=$1 AND m.tenant_id=$2",
        [f.a.actor, f.a.id],
      )
    )[0];
    await request(app.getHttpServer())
      .put(`/api/v1/staff/users/${created.body.id}/assignments/role/${role}`)
      .set(headers)
      .send({ version: "1", granted: true })
      .expect(200);
    const [a, b] = await Promise.all([
      request(app.getHttpServer())
        .put(`/api/v1/staff/users/${first.id}/assignments/role/${role}`)
        .set(headers)
        .send({ version: first.version, granted: false }),
      request(app.getHttpServer())
        .put(`/api/v1/staff/users/${created.body.id}/assignments/role/${role}`)
        .set(headers)
        .send({ version: "2", granted: false }),
    ]);
    expect(
      [a.status, b.status].filter((status) => status === 200),
    ).toHaveLength(1);
    expect(
      [a.status, b.status].every((status) => [200, 403, 409].includes(status)),
    ).toBe(true);
    const [result] = await f.owner.query(
      "SELECT count(*)::int AS count FROM membership_role g JOIN tenant_membership m ON m.id=g.membership_id AND m.tenant_id=g.tenant_id JOIN app_user u ON u.id=m.user_id WHERE g.tenant_id=$1 AND g.role_id=$2 AND g.deleted_at IS NULL AND m.status='active' AND u.status='active'",
      [f.a.id, role],
    );
    expect(result.count).toBe(1);
  });
});
