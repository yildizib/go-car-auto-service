import "reflect-metadata";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { DataSource } from "typeorm";
import { configureApp } from "../src/app";
import { PlatformTenantsModule } from "../src/adapters/http/platform-tenants/module";
import { StaffAuthModule } from "../src/adapters/http/staff-auth/module";
import { StaffContextModule } from "../src/adapters/http/staff-context/module";
import { TenantAdministrationModule } from "../src/adapters/http/tenant-administration/module";
import { TenantUsersModule } from "../src/adapters/http/tenant-users/module";
import { PlatformTenantsService } from "../src/application/platform-tenants/service";
import { StaffAuthService } from "../src/application/staff-auth/service";
import { StaffContextService } from "../src/application/staff-context/service";
import { TenantAdministrationService } from "../src/application/tenant-administration/service";
import { TenantUsersService } from "../src/application/tenant-users/service";
import { OrmPlatformDirectory } from "../src/adapters/persistence/platform-tenants/orm-platform-directory";
import { provisionDirectoryRole } from "../src/adapters/persistence/provision-directory-role";
import { runtimeEntities } from "../src/adapters/persistence/orm/runtime-entities";
import {
  createDirectorySource,
  ScopedDataSource,
} from "../src/adapters/persistence/orm/runtime-sources";
import {
  OrmStaffAuthAudit,
  OrmStaffAuthStore,
} from "../src/adapters/persistence/staff-auth/orm-store";
import { OrmStaffContextStore } from "../src/adapters/persistence/staff-context/store";
import { ScopedRolesLocations } from "../src/adapters/persistence/tenant-administration/scoped-roles-locations";
import { OrmTenantUsers } from "../src/adapters/persistence/tenant-users/tenant-users.repository";
import { hashToken, newToken } from "../src/domain/platform-auth/crypto";
import { PERMISSION_KEYS } from "../src/domain/permissions/catalog";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

describe("platform provisioning through real restricted PostgreSQL HTTP", () => {
  jest.setTimeout(90000);
  const suffix = randomBytes(8).toString("hex");
  const directoryRole = `httpdir_${suffix}`,
    staffRole = `httpstaff_${suffix}`;
  const directoryPassword = "DirectoryHttpTest1234",
    staffPassword = "StaffHttpTest123456";
  const platformToken = newToken();
  let fixture: TwoTenantFixture;
  let directory: ScopedDataSource<"directory">;
  let staffDb: DataSource, tenantDb: DataSource;
  let directoryCreated = false,
    staffCreated = false;
  let app: INestApplication;
  let platformActor: string;

  beforeAll(async () => {
    const base = process.env.TEST_DATABASE_URL;
    if (!base)
      throw new Error("TEST_DATABASE_URL must name a disposable database");
    fixture = await createTwoTenantFixture(base);
    const owner = new URL(base);
    owner.searchParams.set("options", `-c search_path=${fixture.schema}`);
    await provisionDirectoryRole(
      owner.toString(),
      directoryRole,
      directoryPassword,
      [staffRole, "tenant", "platform", "support", "worker"],
      [
        staffPassword,
        "tenant-pass",
        "platform-pass",
        "support-pass",
        "worker-pass",
      ],
    );
    directoryCreated = true;
    execFileSync(
      process.execPath,
      ["dist/adapters/persistence/staff-auth/provision-staff-role.js"],
      {
        env: {
          ...process.env,
          DATABASE_URL: base,
          PGOPTIONS: `-c search_path=${fixture.schema}`,
          STAFF_AUTH_DB_ROLE: staffRole,
          STAFF_AUTH_DB_PASSWORD: staffPassword,
          TENANT_DB_PASSWORD: "TenantHttpTestPassword123",
        },
        stdio: "pipe",
      },
    );
    staffCreated = true;
    await fixture.owner.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.request_id',$2,false),set_config('app.event_time',$3,false),set_config('app.action','fixture',false),set_config('app.tenant_id','',false)",
      [fixture.system, randomUUID(), new Date().toISOString()],
    );
    const [admin] = await fixture.owner.query(
      "INSERT INTO platform_admin(login_name,password_hash,status,created_at,created_by) VALUES ('http-platform','hash','active',now(),$1) RETURNING id",
      [fixture.system],
    );
    const [actor] = await fixture.owner.query(
      "INSERT INTO actor(kind,platform_admin_id,created_at) VALUES ('platform_admin',$1,now()) RETURNING id",
      [admin.id],
    );
    platformActor = actor.id as string;
    await fixture.owner.query(
      "INSERT INTO platform_session(platform_admin_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES($1,'http-refresh',$2,clock_timestamp()+interval '1 hour',clock_timestamp()+interval '2 hours',now(),$3)",
      [admin.id, hashToken(platformToken), fixture.system],
    );
    const dirUrl = new URL(base);
    dirUrl.username = directoryRole;
    dirUrl.password = directoryPassword;
    dirUrl.searchParams.set("options", `-c search_path=${fixture.schema}`);
    directory = await createDirectorySource(dirUrl.toString(), directoryRole);
    const staffUrl = new URL(base);
    staffUrl.username = staffRole;
    staffUrl.password = staffPassword;
    staffDb = new DataSource({
      type: "postgres",
      url: staffUrl.toString(),
      entities: [...runtimeEntities.staff],
      extra: { options: `-c search_path=${fixture.schema}` },
    });
    tenantDb = new DataSource({
      type: "postgres",
      url: fixture.pool.options.connectionString,
      entities: [...runtimeEntities.tenant],
      extra: { options: `-c search_path=${fixture.schema}` },
    });
    await staffDb.initialize();
    await tenantDb.initialize();
    const staffSource = { role: "staff" as const, dataSource: staffDb };
    const tenantSource = { role: "tenant" as const, dataSource: tenantDb };
    const auth = new StaffAuthService(
      new OrmStaffAuthStore(staffSource, staffRole),
      new OrmStaffAuthAudit(staffSource, staffRole, fixture.system),
    );
    const context = new StaffContextService(
      auth,
      new OrmStaffContextStore(staffSource, staffRole),
    );
    const module = await Test.createTestingModule({
      imports: [
        PlatformTenantsModule.register(
          new PlatformTenantsService(
            new OrmPlatformDirectory(directory, directoryRole),
          ),
        ),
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
    if (directory?.dataSource.isInitialized)
      await directory.dataSource.destroy();
    if (staffDb?.isInitialized) await staffDb.destroy();
    if (tenantDb?.isInitialized) await tenantDb.destroy();
    if (fixture) {
      for (const role of [
        directoryCreated ? directoryRole : null,
        staffCreated ? staffRole : null,
      ]) {
        if (role) {
          await fixture.owner.query(`DROP OWNED BY ${role}`);
          await fixture.owner.query(`DROP ROLE ${role}`);
        }
      }
      await fixture.cleanup();
    }
  });

  it("provisions, forces first password change, grants admin access, and rolls back duplicates", async () => {
    const server = app.getHttpServer();
    const platform = `Bearer ${platformToken}`;
    const input = {
      name: "Provisioned garage",
      defaultLocale: "tr",
      locationName: "First location",
      adminLogin: "provisioned-admin",
      adminName: "First admin",
    };
    const created = await request(server)
      .post("/api/v1/platform/tenants")
      .set("Authorization", platform)
      .send(input)
      .expect(201);
    expect(created.headers["cache-control"]).toContain("no-store");
    const tenant = created.body.tenant as {
      id: string;
      name: string;
      status: string;
      defaultLocale: string;
    };
    const temporary = created.body.temporaryPassword as string;
    const [identity] = await fixture.owner.query(
      "SELECT password_hash FROM app_user WHERE login_name=$1",
      [input.adminLogin],
    );
    const temporaryHash = identity.password_hash as string;
    expect(temporaryHash).not.toContain(temporary);
    expect(tenant).toMatchObject({
      name: input.name,
      status: "active",
      defaultLocale: "tr",
    });
    expect(temporary).toHaveLength(43);
    const list = await request(server)
      .get("/api/v1/platform/tenants")
      .set("Authorization", platform)
      .expect(200);
    expect(list.body.items).toContainEqual(tenant);
    await request(server)
      .get(`/api/v1/platform/tenants/${tenant.id}`)
      .set("Authorization", platform)
      .expect(200, tenant);
    const first = await request(server)
      .post("/api/v1/staff/sessions/sign-in")
      .send({ loginName: input.adminLogin, password: temporary })
      .expect(200);
    expect(first.body.mustChangePassword).toBe(true);
    const initial = `Bearer ${first.body.accessToken as string}`;
    await request(server)
      .get("/api/v1/staff/context/tenants")
      .set("Authorization", initial)
      .expect(403);
    const changed = await request(server)
      .post("/api/v1/staff/sessions/password")
      .set("Authorization", initial)
      .send({ newPassword: "ChangedPassword123!" })
      .expect(200);
    expect(changed.body.mustChangePassword).toBe(false);
    await request(server)
      .post("/api/v1/staff/sessions/sign-in")
      .send({ loginName: input.adminLogin, password: temporary })
      .expect(401);
    const permanent = await request(server)
      .post("/api/v1/staff/sessions/sign-in")
      .send({
        loginName: input.adminLogin,
        password: "ChangedPassword123!",
      })
      .expect(200);
    expect(permanent.body.mustChangePassword).toBe(false);
    const access = `Bearer ${permanent.body.accessToken as string}`;
    const choices = await request(server)
      .get("/api/v1/staff/context/tenants")
      .set("Authorization", access)
      .expect(200);
    expect(choices.body.items).toEqual([{ id: tenant.id, name: input.name }]);
    const locations = await request(server)
      .get(`/api/v1/staff/context/tenants/${tenant.id}/locations`)
      .set("Authorization", access)
      .expect(200);
    expect(locations.body.items).toHaveLength(1);
    const location = locations.body.items[0] as { id: string; name: string };
    expect(location.name).toBe(input.locationName);
    await request(server)
      .post("/api/v1/staff/context/selection")
      .set("Authorization", access)
      .send({ tenantId: tenant.id, locationId: location.id })
      .expect(200);
    const headers = {
      Authorization: access,
      "X-Tenant-Id": tenant.id,
      "X-Location-Id": location.id,
    };
    const permissions = await request(server)
      .get("/api/v1/staff/administration/access")
      .set(headers)
      .expect(200);
    expect(permissions.body.items.sort()).toEqual([...PERMISSION_KEYS].sort());
    const roles = await request(server)
      .get("/api/v1/staff/administration/roles")
      .set(headers)
      .expect(200);
    expect(roles.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Tenant Admin", protectedAdmin: true }),
      ]),
    );
    const adminRole = roles.body.items.find(
      (role: { name: string }) => role.name === "Tenant Admin",
    ) as { id: string };
    const users = await request(server)
      .get("/api/v1/staff/users")
      .set(headers)
      .expect(200);
    expect(users.body.items).toHaveLength(1);
    const membership = users.body.items[0] as {
      id: string;
      displayName: string;
      status: string;
      version: string;
    };
    expect(membership).toMatchObject({
      displayName: input.adminName,
      status: "active",
    });
    const detail = await request(server)
      .get(`/api/v1/staff/users/${membership.id}`)
      .set(headers)
      .expect(200);
    expect(detail.body.roleIds).toContain(adminRole.id);
    expect(detail.body.locationIds).toEqual([location.id]);
    await request(server)
      .patch(`/api/v1/staff/users/${membership.id}`)
      .set(headers)
      .send({
        version: membership.version,
        displayName: membership.displayName,
        status: "inactive",
      })
      .expect(409);
    await request(server)
      .put(
        `/api/v1/staff/users/${membership.id}/assignments/role/${adminRole.id}`,
      )
      .set(headers)
      .send({ version: membership.version, granted: false })
      .expect(409);
    const stillActive = await request(server)
      .get(`/api/v1/staff/users/${membership.id}`)
      .set(headers)
      .expect(200);
    expect(stillActive.body.status).toBe("active");
    expect(stillActive.body.roleIds).toContain(adminRole.id);
    const duplicate = await request(server)
      .post("/api/v1/platform/tenants")
      .set("Authorization", platform)
      .send({ ...input, name: "Must roll back" })
      .expect(409);
    expect(JSON.stringify(duplicate.body)).not.toContain(input.adminLogin);
    expect(
      await fixture.owner.query("SELECT id FROM tenant WHERE name=$1", [
        "Must roll back",
      ]),
    ).toHaveLength(0);
    expect(
      await fixture.owner.query(
        "SELECT id FROM audit_event WHERE request_id=$1",
        [duplicate.headers["x-request-id"]],
      ),
    ).toHaveLength(0);
    const audit = await fixture.owner.query(
      "SELECT * FROM audit_event WHERE request_id=$1",
      [created.headers["x-request-id"]],
    );
    expect(audit.length).toBeGreaterThan(8);
    expect(
      audit.every(
        (row: { created_by: string; request_id: string }) =>
          row.created_by === platformActor &&
          row.request_id === created.headers["x-request-id"],
      ),
    ).toBe(true);
    expect(audit).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          subject_type: "tenant",
          subject_id: tenant.id,
          tenant_id: null,
        }),
        expect.objectContaining({
          subject_type: "location",
          subject_id: location.id,
          tenant_id: tenant.id,
        }),
        expect.objectContaining({
          subject_type: "tenant_membership",
          subject_id: membership.id,
          tenant_id: tenant.id,
        }),
        expect.objectContaining({
          subject_type: "membership_location",
          tenant_id: tenant.id,
        }),
        expect.objectContaining({
          subject_type: "membership_role",
          tenant_id: tenant.id,
        }),
        expect.objectContaining({
          subject_type: "tenant_role",
          subject_id: adminRole.id,
          tenant_id: tenant.id,
        }),
      ]),
    );
    expect(JSON.stringify(audit)).not.toContain(temporary);
    expect(JSON.stringify(audit)).not.toContain(temporaryHash);
    expect(JSON.stringify(audit)).not.toContain("password_hash");
    const allAudit = JSON.stringify(
      await fixture.owner.query("SELECT * FROM audit_event"),
    );
    expect(allAudit).not.toContain(temporary);
    expect(allAudit).not.toContain("ChangedPassword123!");
  });
});
