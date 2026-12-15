import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { NestFactory } from "@nestjs/core";
import { DataSource, Repository } from "typeorm";
import request from "supertest";
import sharp from "sharp";
import { bootstrap } from "../src/main";
import {
  createRuntimeSources,
  createSupportSource,
  ScopedDataSource,
} from "../src/adapters/persistence/orm/runtime-sources";
import { provisionSupportRole } from "../src/adapters/persistence/provision-support-role";
import { provisionDirectoryRole } from "../src/adapters/persistence/provision-directory-role";
import { provisionSupportLifecycleRole } from "../src/adapters/persistence/provision-support-lifecycle-role";
import { MediaAssetEntity } from "../src/adapters/persistence/orm/work-media.entity";
import { PlatformAuthActorEntity } from "../src/adapters/persistence/platform-auth/orm-platform-scope";
import * as platformScope from "../src/adapters/persistence/platform-auth/orm-platform-scope";
import { newToken, hashToken } from "../src/domain/platform-auth/crypto";
import { hashPassword, tokenHash } from "../src/domain/staff-auth/password";
import { RolePermissionEntity } from "../src/adapters/persistence/orm/role-permission.entity";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

describe("scoped ORM runtime bootstrap", () => {
  let fixture: TwoTenantFixture;
  let roles: string[];
  let tenantRole: string;
  let runtimeEnv: NodeJS.ProcessEnv;
  let sources:
    | {
        tenant: ScopedDataSource<"tenant">;
        staff: ScopedDataSource<"staff">;
        platform: ScopedDataSource<"platform">;
        support: ScopedDataSource<"support">;
      }
    | undefined;

  beforeAll(async () => {
    const ownerUrl = process.env.TEST_DATABASE_URL;
    if (!ownerUrl) throw new Error("TEST_DATABASE_URL required");
    fixture = await createTwoTenantFixture(ownerUrl);
    const suffix = randomBytes(6).toString("hex");
    roles = ["staff", "platform", "support", "directory", "lifecycle"].map(
      (kind) => `ge015_runtime_${kind}_${suffix}`,
    );
    const tenant = new URL(fixture.pool.options.connectionString!);
    tenantRole = decodeURIComponent(tenant.username);
    tenant.searchParams.set("options", `-c search_path=${fixture.schema}`);
    const password = (index: number) => `RuntimeRolePassword${index}12345`;
    const env = {
      ...process.env,
      DATABASE_URL: ownerUrl,
      PGOPTIONS: `-c search_path=${fixture.schema}`,
      TENANT_DB_ROLE: decodeURIComponent(tenant.username),
      TENANT_DB_PASSWORD: decodeURIComponent(tenant.password),
      STAFF_AUTH_DB_ROLE: roles[0],
      STAFF_AUTH_DB_PASSWORD: password(0),
      PLATFORM_AUTH_ROLE: roles[1],
      PLATFORM_AUTH_PASSWORD: password(1),
      PLATFORM_AUTH_DB_PASSWORD: password(1),
    };
    for (const script of [
      "staff-auth/provision-staff-role.js",
      "platform-auth/provision-platform-auth-role.js",
    ])
      execFileSync(process.execPath, [`dist/adapters/persistence/${script}`], {
        env,
        stdio: "pipe",
      });
    const supportOwner = new URL(ownerUrl);
    supportOwner.searchParams.set(
      "options",
      `-c search_path=${fixture.schema}`,
    );
    await provisionSupportRole(
      supportOwner.toString(),
      roles[2],
      password(2),
      [decodeURIComponent(tenant.username), roles[0], roles[1], "worker"],
      [
        decodeURIComponent(tenant.password),
        password(0),
        password(1),
        "worker-secret",
      ],
    );
    await provisionDirectoryRole(
      supportOwner.toString(),
      roles[3],
      password(3),
      [tenantRole, roles[0], roles[1], roles[2], "worker"],
      [
        decodeURIComponent(tenant.password),
        password(0),
        password(1),
        password(2),
        "worker-secret",
      ],
    );
    await provisionSupportLifecycleRole(
      supportOwner.toString(),
      roles[4],
      password(4),
      [tenantRole, roles[0], roles[1], roles[2], roles[3], "worker"],
      [
        decodeURIComponent(tenant.password),
        password(0),
        password(1),
        password(2),
        password(3),
        "worker-secret",
      ],
    );
    const url = (role: string, secret: string) => {
      const value = new URL(ownerUrl);
      value.username = role;
      value.password = secret;
      value.searchParams.set("options", `-c search_path=${fixture.schema}`);
      return value.toString();
    };
    runtimeEnv = {
      ...env,
      DATABASE_URL: tenant.toString(),
      STAFF_AUTH_DATABASE_URL: url(roles[0], password(0)),
      PLATFORM_AUTH_DATABASE_URL: url(roles[1], password(1)),
      SUPPORT_DATABASE_URL: url(roles[2], password(2)),
      SUPPORT_DB_ROLE: roles[2],
      DIRECTORY_DATABASE_URL: url(roles[3], password(3)),
      DIRECTORY_DB_ROLE: roles[3],
      SUPPORT_LIFECYCLE_DATABASE_URL: url(roles[4], password(4)),
      SUPPORT_LIFECYCLE_DB_ROLE: roles[4],
      PLATFORM_MFA_KEY: Buffer.alloc(32, 3).toString("base64"),
      PLATFORM_RATE_HMAC_KEY: Buffer.alloc(32, 4).toString("base64"),
    };
    const api = await createRuntimeSources(
      {
        tenant: tenant.toString(),
        staff: url(roles[0], password(0)),
        platform: url(roles[1], password(1)),
      },
      {
        tenant: decodeURIComponent(tenant.username),
        staff: roles[0],
        platform: roles[1],
      },
    );
    try {
      const support = await createSupportSource(
        url(roles[2], password(2)),
        roles[2],
      );
      sources = { ...api, support };
    } catch (error) {
      await Promise.all(
        Object.values(api).map(({ dataSource }) => dataSource.destroy()),
      );
      throw error;
    }
  });

  afterAll(async () => {
    if (sources)
      await Promise.all(
        Object.values(sources).map(async ({ dataSource }) => {
          if (dataSource.isInitialized) await dataSource.destroy();
        }),
      );
    if (fixture) {
      for (const role of roles ?? []) {
        await fixture.owner.query(`DROP OWNED BY ${role}`);
        await fixture.owner.query(`DROP ROLE ${role}`);
      }
      await fixture.cleanup();
    }
  });

  it("enables the canonical row audit trigger on every auditable table in the current schema", async () => {
    expect(
      await fixture.owner.query(
        `SELECT c.relname
           FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname=$1 AND c.relkind IN ('r','p')
            AND c.relname NOT IN ('audit_event','migrations')
            AND NOT EXISTS (
              SELECT 1
                FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
               WHERE t.tgrelid=c.oid AND NOT t.tgisinternal
                 AND t.tgname='audit_row_change' AND t.tgenabled IN ('O','A')
                 AND p.pronamespace=n.oid AND p.proname='audit_row_change'
                 AND t.tgqual IS NULL AND t.tgattr=''::int2vector
                 -- AFTER INSERT OR UPDATE OR DELETE FOR EACH ROW
                 AND t.tgtype=29
            )
          ORDER BY c.relname`,
        [fixture.schema],
      ),
    ).toEqual([]);
  });
  it("registers the correct scoped entities and keeps support function-only", async () => {
    expect(sources).toBeDefined();
    const runtime = sources!;
    expect(
      Object.values(runtime).every(
        ({ dataSource }) => dataSource.isInitialized,
      ),
    ).toBe(true);
    expect(runtime.tenant.dataSource.hasMetadata(MediaAssetEntity)).toBe(true);
    expect(runtime.tenant.dataSource.hasMetadata(RolePermissionEntity)).toBe(
      true,
    );
    expect(runtime.staff.dataSource.hasMetadata(MediaAssetEntity)).toBe(false);
    expect(
      runtime.platform.dataSource.hasMetadata(PlatformAuthActorEntity),
    ).toBe(true);
    expect(runtime.support.dataSource.entityMetadatas).toEqual([]);
    await expect(
      runtime.support.dataSource.query("SELECT * FROM tenant"),
    ).rejects.toThrow();
  });

  it("destroys tenant, staff, and platform sources when support startup fails", async () => {
    const failed = { ...runtimeEnv };
    failed.SUPPORT_DATABASE_URL = runtimeEnv.SUPPORT_DATABASE_URL!.replace(
      "RuntimeRolePassword212345",
      "WrongSupportPassword12345",
    );
    await expectDestroyed(
      () => bootstrap(failed, false),
      [tenantRole, ...roles.slice(0, 2)],
    );
  });

  it("destroys acquired sources if the directory source cannot start", async () => {
    const failed = {
      ...runtimeEnv,
      DIRECTORY_DATABASE_URL: runtimeEnv.DIRECTORY_DATABASE_URL!.replace(
        "RuntimeRolePassword312345",
        "WrongDirectoryPassword12345",
      ),
    };
    await expectDestroyed(
      () => bootstrap(failed, false),
      [tenantRole, ...roles.slice(0, 3)],
    );
  });

  it("destroys acquired sources if lifecycle startup fails", async () => {
    const failed = {
      ...runtimeEnv,
      SUPPORT_LIFECYCLE_DATABASE_URL:
        runtimeEnv.SUPPORT_LIFECYCLE_DATABASE_URL!.replace(
          "RuntimeRolePassword412345",
          "WrongLifecyclePassword123",
        ),
    };
    await expectDestroyed(
      () => bootstrap(failed, false),
      [tenantRole, ...roles.slice(0, 4)],
    );
  });

  it("requires the staff context capability in production bootstrap", async () => {
    await fixture.owner.query(
      `REVOKE EXECUTE ON FUNCTION staff_context_selection(text,bigint,bigint) FROM "${roles[0]}"`,
    );
    try {
      await expect(bootstrap(runtimeEnv, false)).rejects.toThrow(
        "Staff context capability unavailable",
      );
    } finally {
      await fixture.owner.query(
        `GRANT EXECUTE ON FUNCTION staff_context_selection(text,bigint,bigint) TO "${roles[0]}"`,
      );
    }
  });

  it("rejects a current user overridden through connection parameters", async () => {
    const platform = new URL(runtimeEnv.PLATFORM_AUTH_DATABASE_URL!);
    platform.searchParams.set("user", roles[0]);
    platform.searchParams.set("password", "RuntimeRolePassword012345");
    await expect(
      createRuntimeSources(
        {
          tenant: runtimeEnv.DATABASE_URL!,
          staff: runtimeEnv.STAFF_AUTH_DATABASE_URL!,
          platform: platform.toString(),
        },
        {
          tenant: tenantRole,
          staff: roles[0],
          platform: roles[1],
        },
      ),
    ).rejects.toThrow("Unsafe runtime database role");
  });

  it("destroys every acquired source when the system actor is unavailable", async () => {
    const absent = jest
      .spyOn(Repository.prototype, "findOne")
      .mockResolvedValue(null);
    try {
      await expectDestroyed(
        () => bootstrap(runtimeEnv, false),
        [tenantRole, ...roles],
      );
    } finally {
      absent.mockRestore();
    }
  });

  it("destroys every acquired source when platform system preflight fails", async () => {
    const preflight = jest
      .spyOn(platformScope, "withPlatformScope")
      .mockRejectedValue(new Error("Platform system actor unavailable"));
    try {
      await expectDestroyed(
        () => bootstrap(runtimeEnv, false),
        [tenantRole, ...roles],
      );
    } finally {
      preflight.mockRestore();
    }
  });

  it("destroys every acquired source when Nest creation fails", async () => {
    const create = jest
      .spyOn(NestFactory, "create")
      .mockRejectedValue(new Error("Nest creation failed"));
    try {
      await expectDestroyed(
        () => bootstrap(runtimeEnv, false),
        [tenantRole, ...roles],
      );
    } finally {
      create.mockRestore();
    }
  });

  it("owns all four sources until normal Nest shutdown", async () => {
    const app = await bootstrap(runtimeEnv, false);
    try {
      await app.init();
      await request(app.getHttpServer())
        .get("/api/v1/staff/context/tenants")
        .expect(401);
      await request(app.getHttpServer()).get("/api/v1/staff/users").expect(401);
      await request(app.getHttpServer())
        .get("/api/v1/staff/administration/access")
        .expect(401);
      await request(app.getHttpServer()).get("/api/v1/customers").expect(401);
      await request(app.getHttpServer()).get("/api/v1/vehicles").expect(401);
      await request(app.getHttpServer())
        .get("/api/v1/appointments")
        .expect(401);
      await request(app.getHttpServer()).get("/api/v1/templates").expect(401);
      await request(app.getHttpServer()).get("/api/v1/audit").expect(401);
      await request(app.getHttpServer())
        .get("/api/v1/platform/tenants")
        .expect(401);
      await request(app.getHttpServer())
        .get("/api/v1/platform/support-sessions")
        .expect(401);
    } finally {
      await expectDestroyed(() => app.close(), [tenantRole, ...roles], false);
    }
  });

  it("serves the platform identity, directory and session refresh at bootstrap", async () => {
    await fixture.owner.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.request_id',$2,false),set_config('app.event_time',$3,false),set_config('app.action','fixture',false),set_config('app.tenant_id','',false)",
      [fixture.system, randomUUID(), new Date().toISOString()],
    );
    const [admin] = await fixture.owner.query(
      "INSERT INTO platform_admin(login_name,password_hash,status,created_at,created_by) VALUES ('bootstrap-directory','hash','active',now(),$1) RETURNING id",
      [fixture.system],
    );
    const [actor] = await fixture.owner.query(
      "INSERT INTO actor(kind,platform_admin_id,created_at) VALUES ('platform_admin',$1,now()) RETURNING id",
      [admin.id],
    );
    const token = newToken();
    const refreshToken = newToken();
    const [session] = await fixture.owner.query(
      "INSERT INTO platform_session(platform_admin_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES ($1,$2,$3,now()+interval '1 hour',now()+interval '2 hours',now(),$4) RETURNING expires_at",
      [admin.id, hashToken(refreshToken), hashToken(token), fixture.system],
    );
    const app = await bootstrap(runtimeEnv, false);
    try {
      await app.init();
      const auth = `Bearer ${token}`;
      await request(app.getHttpServer())
        .get("/api/v1/platform/auth/me")
        .set("authorization", auth)
        .expect("Cache-Control", "no-store")
        .expect(200, {
          adminId: admin.id,
          actorId: actor.id,
          loginName: "bootstrap-directory",
        });
      const listing = await request(app.getHttpServer())
        .get("/api/v1/platform/tenants")
        .set("authorization", auth)
        .expect(200);
      expect(listing.body.items).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: fixture.a.id })]),
      );
      const created = await request(app.getHttpServer())
        .post("/api/v1/platform/tenants")
        .set("authorization", auth)
        .send({
          name: "Bootstrap tenant",
          defaultLocale: "en",
          locationName: "Main",
          adminLogin: "bootstrap-new-admin",
          adminName: "Administrator",
        })
        .expect(201);
      expect(created.body.temporaryPassword).toMatch(/^[A-Za-z0-9_-]{43}$/);
      await request(app.getHttpServer())
        .get(`/api/v1/platform/tenants/${created.body.tenant.id}`)
        .set("authorization", auth)
        .expect(200);
      const opened = await request(app.getHttpServer())
        .post("/api/v1/platform/support-sessions")
        .set("authorization", auth)
        .send({
          tenantId: fixture.a.id,
          reason: "Bootstrap support",
          durationMinutes: 10,
        })
        .expect(201);
      const sessions = await request(app.getHttpServer())
        .get("/api/v1/platform/support-sessions")
        .set("authorization", auth)
        .expect(200);
      expect(sessions.body.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: opened.body.id }),
        ]),
      );
      await request(app.getHttpServer())
        .get(`/api/v1/platform/support-sessions/${opened.body.id}/summary`)
        .set("authorization", auth)
        .expect(200)
        .expect(({ body }) => expect(body.id).toBe(fixture.a.id));
      await request(app.getHttpServer())
        .post(`/api/v1/platform/support-sessions/${opened.body.id}/summary`)
        .set("authorization", auth)
        .expect(404);
      await request(app.getHttpServer())
        .post("/api/v1/appointments")
        .set("authorization", auth)
        .set("X-Tenant-Id", fixture.a.id)
        .set("X-Location-Id", fixture.a.location)
        .send({
          appointment: {
            contactName: "Example",
            contactPhone: "123",
            reason: "Service",
            scheduledAt: "2026-11-30T10:00:00Z",
          },
        })
        .expect(401);
      expect(
        await fixture.owner.query(
          "SELECT id FROM audit_event WHERE support_session_id=$1 AND action='support.read'",
          [opened.body.id],
        ),
      ).toHaveLength(1);
      const { body: initialStaff } = await request(app.getHttpServer())
        .post("/api/v1/staff/sessions/sign-in")
        .send({
          loginName: "bootstrap-new-admin",
          password: created.body.temporaryPassword,
        })
        .expect(200);
      const { body: staff } = await request(app.getHttpServer())
        .post("/api/v1/staff/sessions/password")
        .set("authorization", `Bearer ${initialStaff.accessToken}`)
        .send({ newPassword: "BootstrapStaffPassword123!" })
        .expect(200);
      const staffAuth = `Bearer ${staff.accessToken}`;
      await request(app.getHttpServer())
        .get("/api/v1/staff/sessions/current")
        .set("authorization", staffAuth)
        .expect(200);
      await request(app.getHttpServer())
        .get(`/api/v1/platform/tenants/${created.body.tenant.id}`)
        .set("authorization", staffAuth)
        .expect(401);
      await request(app.getHttpServer())
        .post("/api/v1/platform/tenants")
        .set("authorization", staffAuth)
        .send({
          name: "Denied bootstrap tenant",
          defaultLocale: "en",
          locationName: "Main",
          adminLogin: "bootstrap-denied-admin",
          adminName: "Denied administrator",
        })
        .expect(401);
      await request(app.getHttpServer())
        .post("/api/v1/platform/support-sessions")
        .set("authorization", staffAuth)
        .send({
          tenantId: created.body.tenant.id,
          reason: "Support for assigned tenant",
          durationMinutes: 10,
        })
        .expect(401);
      await request(app.getHttpServer())
        .post(`/api/v1/platform/support-sessions/${opened.body.id}/end`)
        .set("authorization", staffAuth)
        .expect(401);
      await request(app.getHttpServer())
        .post(`/api/v1/platform/support-sessions/${opened.body.id}/end`)
        .set("authorization", auth)
        .expect(201)
        .expect(({ body }) => expect(body.endedAt).toEqual(expect.any(String)));

      const refreshStartedAt = Date.now();
      const { body: refreshed } = await request(app.getHttpServer())
        .post("/api/v1/platform/auth/refresh")
        .send({ refreshToken })
        .expect("Cache-Control", "no-store")
        .expect(200);
      expect(refreshed).toEqual({
        accessToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        refreshToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        accessExpiresAt: expect.any(String),
        refreshExpiresAt: session.expires_at.toISOString(),
      });
      expect(refreshed.accessToken).not.toBe(token);
      expect(refreshed.refreshToken).not.toBe(refreshToken);
      expect(Date.parse(refreshed.accessExpiresAt)).toBeGreaterThan(
        refreshStartedAt,
      );
      expect(Date.parse(refreshed.accessExpiresAt)).toBeLessThan(
        session.expires_at.getTime(),
      );
    } finally {
      await app.close();
    }
  });

  it("serves staff appointment intake, visit detail and shared private media through the production module", async () => {
    await fixture.owner.query("BEGIN");
    let customerId: string, vehicleId: string;
    try {
      await fixture.owner.query(
        "SELECT set_config('app.actor_id',$1,true),set_config('app.tenant_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
        [fixture.system, fixture.a.id, randomUUID(), new Date().toISOString()],
      );
      await fixture.owner.query(
        "UPDATE app_user SET password_hash=$1,updated_at=now(),updated_by=$2 WHERE login_name='fixture-A'",
        [await hashPassword("ExamplePassword123!"), fixture.system],
      );
      await fixture.owner.query(
        "UPDATE app_user SET password_hash=$1,updated_at=now(),updated_by=$2 WHERE login_name='reader-A'",
        [await hashPassword("ExamplePassword123!"), fixture.system],
      );
      for (const permission of [
        "visit.read",
        "operation.create",
        "checklist.update",
      ]) {
        await fixture.owner.query(
          "INSERT INTO role_permission(tenant_id,role_id,permission_key,created_at,created_by) VALUES($1,$2,$3,now(),$4)",
          [fixture.a.id, fixture.a.customRole, permission, fixture.system],
        );
      }
      const [customer] = await fixture.owner.query(
        "INSERT INTO customer(tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES($1,'person','Boot','Strap','123','active',now(),$2) RETURNING id",
        [fixture.a.id, fixture.system],
      );
      customerId = customer.id;
      const [vehicle] = await fixture.owner.query(
        "INSERT INTO vehicle(tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES($1,'BOOT','BOOT','active',now(),$2) RETURNING id",
        [fixture.a.id, fixture.system],
      );
      vehicleId = vehicle.id;
      await fixture.owner.query(
        "INSERT INTO vehicle_customer(tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES($1,$2,$3,now(),now(),$4)",
        [fixture.a.id, vehicleId, customerId, fixture.system],
      );
      await fixture.owner.query(
        "INSERT INTO membership_location(tenant_id,membership_id,location_id,created_at,created_by) SELECT $1,m.id,$2,now(),$3 FROM tenant_membership m JOIN actor a ON a.app_user_id=m.user_id WHERE m.tenant_id=$1 AND a.id=$4",
        [
          fixture.a.id,
          fixture.a.otherLocation,
          fixture.system,
          fixture.a.actor,
        ],
      );
      await fixture.owner.query("COMMIT");
    } catch (error) {
      await fixture.owner.query("ROLLBACK");
      throw error;
    }
    const mediaRoot = await mkdtemp(join(process.cwd(), ".runtime-media-"));
    const mediaEnv = { ...runtimeEnv, MEDIA_ROOT: mediaRoot };
    const app = await bootstrap(mediaEnv, false);
    try {
      await app.listen(0, "127.0.0.1");
      const session = await request(app.getHttpServer())
        .post("/api/v1/staff/sessions/sign-in")
        .send({ loginName: "fixture-A", password: "ExamplePassword123!" })
        .expect(200);
      const call = (method: "get" | "post" | "patch", path: string) => {
        const agent = request(app.getHttpServer());
        return agent[method](path)
          .set("authorization", `Bearer ${session.body.accessToken}`)
          .set("X-Tenant-Id", fixture.a.id)
          .set("X-Location-Id", fixture.a.location);
      };
      const appointment = await call("post", "/api/v1/appointments")
        .send({
          appointment: {
            contactName: "Boot",
            contactPhone: "123",
            reason: "Service",
            scheduledAt: "2026-11-30T10:00:00Z",
          },
        })
        .expect(201);
      await call(
        "get",
        `/api/v1/intake/preview?customerId=${customerId}&vehicleId=${vehicleId}`,
      )
        .expect(200)
        .expect(({ body }) =>
          expect(body).toEqual({
            customerId,
            vehicleId,
            customerName: "Boot Strap",
            plate: "BOOT",
            vin: null,
            locationId: fixture.a.location,
          }),
        );
      await call(
        "get",
        `/api/v1/intake/appointments/${appointment.body.id}/preview`,
      )
        .expect(200)
        .expect(({ body }) => expect(body.canConvert).toBe(true));
      const visit = await call("post", "/api/v1/intake")
        .send({
          customerId,
          vehicleId,
          complaint: "Service",
          odometerKm: 1,
          dropOff: { name: "Boot", phone: "123" },
          appointmentId: appointment.body.id,
          appointmentVersion: appointment.body.version,
        })
        .expect(201);
      expect(visit.body).toMatchObject({
        customerId,
        vehicleId,
        appointmentId: appointment.body.id,
        status: "open",
      });
      expect(visit.body.createdAt).toMatch(/\.\d{6}Z$/);
      const list = await call("get", "/api/v1/visits?status=open").expect(200);
      expect(list.body.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: visit.body.id, status: "open" }),
        ]),
      );
      const detail = await call(
        "get",
        `/api/v1/visits/${visit.body.id}`,
      ).expect(200);
      expect(detail.body).toMatchObject({
        customerName: "Boot Strap",
        plate: "BOOT",
      });
      const history = await call(
        "get",
        `/api/v1/customers/${customerId}/history/visits`,
      ).expect(200);
      expect(history.body.items).toEqual([
        expect.objectContaining({
          id: visit.body.id,
          customerId,
          vehicleId,
          locationId: fixture.a.location,
          locationName: "primary",
        }),
      ]);
      await call("patch", `/api/v1/visits/${visit.body.id}`)
        .send({
          version: detail.body.version,
          complaint: "Updated",
          odometerKm: 2,
        })
        .expect(200)
        .expect(({ body }) =>
          expect(body).toMatchObject({
            complaint: "Updated",
            odometerKm: 2,
            version: "2",
          }),
        );
      const template = await call("post", "/api/v1/templates")
        .send({
          code: "BOOT-CHECKLIST",
          title: { tr: "Bakım", en: "Service", es: "Servicio" },
          suggestAtKm: 5000,
          items: [{ tr: "Fren", en: "Brake", es: "Freno" }],
        })
        .expect(201);
      const revision = template.body.revision;
      const operationPath = `/api/v1/visits/${visit.body.id}/operations`;
      await call("post", operationPath)
        .send({ revisionId: revision.id })
        .expect(404);
      await call("post", `/api/v1/templates/revisions/${revision.id}/publish`)
        .send({ version: revision.version })
        .expect(200);
      const operation = await call("post", operationPath)
        .send({ revisionId: revision.id, note: "confirmed" })
        .expect(201);
      expect(operation.body.items).toEqual([
        expect.objectContaining({
          labelTrSnapshot: "Fren",
          labelEnSnapshot: "Brake",
          labelEsSnapshot: "Freno",
          status: "pending",
        }),
      ]);
      const item = operation.body.items[0];
      const itemPath = `${operationPath}/${operation.body.operation.id}/items/${item.id}`;
      await fixture.owner.startTransaction();
      try {
        await fixture.owner.query(
          "SELECT set_config('app.actor_id',$1,true),set_config('app.tenant_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
          [
            fixture.system,
            fixture.a.id,
            randomUUID(),
            new Date().toISOString(),
          ],
        );
        await fixture.owner.query(
          "UPDATE service_operation SET updated_at='2026-01-01T00:00:00.123456Z',updated_by=$1 WHERE id=$2",
          [fixture.system, operation.body.operation.id],
        );
        await fixture.owner.query(
          "UPDATE operation_checklist_item SET updated_at='2026-01-01T00:00:00.654321Z',updated_by=$1 WHERE id=$2",
          [fixture.system, item.id],
        );
        await fixture.owner.commitTransaction();
      } catch (error) {
        await fixture.owner.rollbackTransaction();
        throw error;
      }
      const preciseList = await call("get", operationPath).expect(200);
      expect(preciseList.body.items[0].updatedAt).toBe(
        "2026-01-01T00:00:00.123456Z",
      );
      const preciseDetail = await call(
        "get",
        `${operationPath}/${operation.body.operation.id}`,
      ).expect(200);
      expect(preciseDetail.body.operation.updatedAt).toBe(
        "2026-01-01T00:00:00.123456Z",
      );
      expect(preciseDetail.body.items[0].updatedAt).toBe(
        "2026-01-01T00:00:00.654321Z",
      );
      const beforeExpiry = await fixture.owner.query(
        "SELECT o.version AS operation_version, i.version AS item_version, i.status, (SELECT count(*)::int FROM audit_event WHERE tenant_id=$1 AND subject_id IN (o.id,i.id) AND subject_type IN ('service_operation','operation_checklist_item')) AS audits FROM service_operation o JOIN operation_checklist_item i ON i.operation_id=o.id WHERE o.id=$2 AND i.id=$3",
        [fixture.a.id, operation.body.operation.id, item.id],
      );
      for (const expiry of ["access_expires_at", "expires_at"] as const) {
        const [{ deadline }] = await fixture.owner.query(
          `WITH updated AS (
             UPDATE auth_session SET ${expiry}=GREATEST(date_trunc('milliseconds',clock_timestamp()),$2::timestamptz)+interval '5 seconds'
             WHERE access_token_hash=$1 RETURNING ${expiry} AS deadline
           ) SELECT deadline FROM updated`,
          [tokenHash(session.body.accessToken), new Date()],
        );
        await fixture.owner.startTransaction();
        let pending: Promise<request.Response> | undefined;
        try {
          if (expiry === "access_expires_at") {
            await fixture.owner.query(
              "SELECT pg_advisory_xact_lock(hashtextextended('go-electric-admin:' || $1::text,0))",
              [fixture.a.id],
            );
          } else {
            await fixture.owner.query(
              "SELECT id FROM operation_checklist_item WHERE id=$1 FOR UPDATE",
              [item.id],
            );
          }
          pending = call("patch", itemPath)
            .send({
              operationVersion: operation.body.operation.version,
              version: item.version,
              status: "done",
            })
            .then((response) => response);
          let waiting = false;
          for (let attempt = 0; attempt < 80 && !waiting; attempt++) {
            await fixture.owner.query("SELECT pg_stat_clear_snapshot()");
            const [state] = await fixture.owner.query(
              `SELECT EXISTS(SELECT 1 FROM pg_stat_activity
               WHERE wait_event_type='Lock' AND query LIKE $1
                 AND pg_backend_pid()=ANY(pg_blocking_pids(pid))) AS waiting`,
              [
                expiry === "access_expires_at"
                  ? "%pg_advisory_xact_lock%"
                  : "%OperationChecklistItemEntity%",
              ],
            );
            waiting = state.waiting;
            if (!waiting) await fixture.owner.query("SELECT pg_sleep(0.05)");
          }
          expect(waiting).toBe(true);
          await fixture.owner.query("SELECT pg_sleep_until($1::timestamptz)", [
            deadline,
          ]);
          // SQL rejects the write; the application clock classifies it as expired.
          while (Date.now() < deadline.getTime()) {
            await delay(deadline.getTime() - Date.now());
          }
        } finally {
          await fixture.owner.rollbackTransaction();
        }
        expect((await pending!).status).toBe(401);
        expect(
          await fixture.owner.query(
            "SELECT o.version AS operation_version, i.version AS item_version, i.status, (SELECT count(*)::int FROM audit_event WHERE tenant_id=$1 AND subject_id IN (o.id,i.id) AND subject_type IN ('service_operation','operation_checklist_item')) AS audits FROM service_operation o JOIN operation_checklist_item i ON i.operation_id=o.id WHERE o.id=$2 AND i.id=$3",
            [fixture.a.id, operation.body.operation.id, item.id],
          ),
        ).toEqual(beforeExpiry);
        const replacement = await request(app.getHttpServer())
          .post("/api/v1/staff/sessions/sign-in")
          .send({ loginName: "fixture-A", password: "ExamplePassword123!" })
          .expect(200);
        session.body.accessToken = replacement.body.accessToken;
      }
      await call("get", `${operationPath}/${operation.body.operation.id}`)
        .set("X-Location-Id", fixture.a.otherLocation)
        .expect(200);
      const beforeDenied = await fixture.owner.query(
        "SELECT count(*)::int AS count FROM audit_event WHERE tenant_id=$1 AND subject_type='operation_checklist_item' AND subject_id=$2",
        [fixture.a.id, item.id],
      );
      await call("patch", itemPath)
        .set("X-Location-Id", fixture.a.otherLocation)
        .send({
          operationVersion: operation.body.operation.version,
          version: item.version,
          status: "done",
        })
        .expect(403);
      const afterDenied = await fixture.owner.query(
        "SELECT count(*)::int AS count FROM audit_event WHERE tenant_id=$1 AND subject_type='operation_checklist_item' AND subject_id=$2",
        [fixture.a.id, item.id],
      );
      expect(afterDenied).toEqual(beforeDenied);
      await call("patch", itemPath)
        .send({
          operationVersion: operation.body.operation.version,
          version: item.version,
          status: "not_applicable",
        })
        .expect(400);
      expect(
        await fixture.owner.query(
          "SELECT count(*)::int AS count FROM audit_event WHERE tenant_id=$1 AND subject_type='operation_checklist_item' AND subject_id=$2",
          [fixture.a.id, item.id],
        ),
      ).toEqual(beforeDenied);
      const changed = await call("patch", itemPath)
        .send({
          operationVersion: operation.body.operation.version,
          version: item.version,
          status: "done",
        })
        .expect(200);
      expect(changed.body.items[0]).toMatchObject({
        status: "done",
        updatedBy: fixture.a.actor,
      });
      const afterChange = await fixture.owner.query(
        "SELECT count(*)::int AS count FROM audit_event WHERE tenant_id=$1 AND subject_type='operation_checklist_item' AND subject_id=$2",
        [fixture.a.id, item.id],
      );
      await call("patch", itemPath)
        .send({
          operationVersion: operation.body.operation.version,
          version: item.version,
          status: "pending",
        })
        .expect(409);
      expect(
        await fixture.owner.query(
          "SELECT count(*)::int AS count FROM audit_event WHERE tenant_id=$1 AND subject_type='operation_checklist_item' AND subject_id=$2",
          [fixture.a.id, item.id],
        ),
      ).toEqual(afterChange);
      const current = await call(
        "get",
        `${operationPath}/${operation.body.operation.id}`,
      ).expect(200);
      expect(current.body.items[0].status).toBe("done");
      const openapi = await request(app.getHttpServer())
        .get("/api/v1/openapi.json")
        .expect(200);
      expect(
        openapi.body.paths[
          "/api/v1/visits/{visitId}/operations/{operationId}/items/{itemId}"
        ].patch.responses["409"],
      ).toBeDefined();
      const readerSession = await request(app.getHttpServer())
        .post("/api/v1/staff/sessions/sign-in")
        .send({ loginName: "reader-A", password: "ExamplePassword123!" })
        .expect(200);
      const reader = (method: "get" | "post" | "patch", path: string) => {
        const agent = request(app.getHttpServer());
        return agent[method](path)
          .set("authorization", `Bearer ${readerSession.body.accessToken}`)
          .set("X-Tenant-Id", fixture.a.id)
          .set("X-Location-Id", fixture.a.location);
      };
      await reader(
        "get",
        `${operationPath}/${operation.body.operation.id}`,
      ).expect(200);
      await reader("post", operationPath)
        .send({ revisionId: revision.id })
        .expect(403);
      await reader("patch", `${operationPath}/${operation.body.operation.id}`)
        .send({ version: changed.body.operation.version, note: "denied" })
        .expect(403);
      const readerChange = await reader("patch", itemPath)
        .send({
          operationVersion: changed.body.operation.version,
          version: changed.body.items[0].version,
          status: "pending",
        })
        .expect(200);
      expect(readerChange.body.items[0]).toMatchObject({
        status: "pending",
        updatedBy: fixture.a.readerActor,
      });
      await fixture.owner.startTransaction();
      try {
        await fixture.owner.query(
          "SELECT set_config('app.actor_id',$1,true),set_config('app.tenant_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
          [
            fixture.system,
            fixture.a.id,
            randomUUID(),
            new Date().toISOString(),
          ],
        );
        await fixture.owner.query(
          "INSERT INTO role_permission(tenant_id,role_id,permission_key,created_at,created_by) VALUES($1,$2,'checklist.apply',now(),$3)",
          [fixture.a.id, fixture.a.customRole, fixture.system],
        );
        await fixture.owner.commitTransaction();
      } catch (error) {
        await fixture.owner.rollbackTransaction();
        throw error;
      }
      await reader("get", "/api/v1/templates/published?limit=25&offset=0")
        .expect(200)
        .expect(({ body }) =>
          expect(body.items).toEqual(
            expect.arrayContaining([
              expect.objectContaining({ id: revision.id }),
            ]),
          ),
        );
      await reader("post", operationPath)
        .send({ revisionId: revision.id })
        .expect(201);
      const png = await sharp({
        create: { width: 2, height: 2, channels: 3, background: "#345678" },
      })
        .png()
        .toBuffer();
      const mediaPath = `/api/v1/visits/${visit.body.id}/media`;
      const media = await call("post", mediaPath)
        .set("Content-Type", "image/png")
        .set("Idempotency-Key", randomUUID())
        .send(png)
        .expect(201);
      expect(media.body).toMatchObject({
        visitId: visit.body.id,
        mimeType: "image/png",
        sizeBytes: png.length,
      });
      const second = await bootstrap(mediaEnv, false);
      try {
        await second.listen(0, "127.0.0.1");
        const gallery = await request(second.getHttpServer())
          .get(mediaPath)
          .set("authorization", `Bearer ${session.body.accessToken}`)
          .set("X-Tenant-Id", fixture.a.id)
          .set("X-Location-Id", fixture.a.location)
          .expect(200);
        expect(gallery.body.items).toEqual([media.body]);
        const content = await request(second.getHttpServer())
          .get(`${mediaPath}/${media.body.id}/content`)
          .set("authorization", `Bearer ${session.body.accessToken}`)
          .set("X-Tenant-Id", fixture.a.id)
          .set("X-Location-Id", fixture.a.location)
          .expect(200);
        expect(content.body).toEqual(png);
        expect(content.headers["cache-control"]).toBe("private, no-store");
      } finally {
        await second.close();
      }
      await fixture.owner.startTransaction();
      try {
        await fixture.owner.query(
          "SELECT set_config('app.actor_id',$1,true),set_config('app.tenant_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
          [
            fixture.system,
            fixture.a.id,
            randomUUID(),
            new Date().toISOString(),
          ],
        );
        await fixture.owner.query(
          "INSERT INTO visit_handover(tenant_id,visit_id,kind,person_name,staff_user_id,created_at,created_by) SELECT $1,$2,'pickup','Test',app_user_id,now(),$3 FROM actor WHERE id=$4",
          [fixture.a.id, visit.body.id, fixture.system, fixture.a.actor],
        );
        await fixture.owner.query(
          "UPDATE service_visit SET status='closed',closed_at=now(),result_summary='Done',pending_items_reason='Test',updated_at=now(),updated_by=$1 WHERE id=$2",
          [fixture.system, visit.body.id],
        );
        await fixture.owner.commitTransaction();
      } catch (error) {
        await fixture.owner.rollbackTransaction();
        throw error;
      }
      const beforeClosed = await fixture.owner.query(
        "SELECT count(*)::int AS count FROM audit_event WHERE tenant_id=$1 AND subject_type='operation_checklist_item' AND subject_id=$2",
        [fixture.a.id, item.id],
      );
      await call("patch", itemPath)
        .send({
          operationVersion: readerChange.body.operation.version,
          version: readerChange.body.items[0].version,
          status: "done",
        })
        .expect(409);
      expect(
        await fixture.owner.query(
          "SELECT count(*)::int AS count FROM audit_event WHERE tenant_id=$1 AND subject_type='operation_checklist_item' AND subject_id=$2",
          [fixture.a.id, item.id],
        ),
      ).toEqual(beforeClosed);
    } finally {
      await app.close();
      await rm(mediaRoot, { recursive: true, force: true });
    }
  }, 30000);

  it("creates distinct bigint customer IDs concurrently across two HTTP instances", async () => {
    const password = "BigintFixturePassword123!";
    await fixture.owner.startTransaction();
    try {
      await fixture.owner.query(
        "SELECT set_config('app.actor_id',$1,true),set_config('app.tenant_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
        [fixture.system, fixture.b.id, randomUUID(), new Date().toISOString()],
      );
      await fixture.owner.query(
        "UPDATE app_user SET password_hash=$1,updated_at=now(),updated_by=$2 WHERE login_name='fixture-B'",
        [await hashPassword(password), fixture.system],
      );
      await fixture.owner.commitTransaction();
    } catch (error) {
      await fixture.owner.rollbackTransaction();
      throw error;
    }
    const firstId = "9007199254740993";
    await fixture.owner.query(
      "SELECT setval(pg_get_serial_sequence('customer','id'), $1::bigint, false)",
      [firstId],
    );
    const first = await bootstrap(runtimeEnv, false);
    let second: Awaited<ReturnType<typeof bootstrap>> | undefined;
    try {
      second = await bootstrap(runtimeEnv, false);
      await Promise.all([
        first.listen(0, "127.0.0.1"),
        second.listen(0, "127.0.0.1"),
      ]);
      const firstHttp = request(first.getHttpServer());
      const secondHttp = request(second.getHttpServer());
      const { body: session } = await firstHttp
        .post("/api/v1/staff/sessions/sign-in")
        .send({ loginName: "fixture-B", password })
        .expect(200);
      const headers = {
        authorization: `Bearer ${session.accessToken}`,
        "X-Tenant-Id": fixture.b.id,
        "X-Location-Id": fixture.b.location,
      };
      const customers = [
        { write: firstHttp, read: secondHttp, firstName: "First" },
        { write: secondHttp, read: firstHttp, firstName: "Second" },
      ];
      const created = await Promise.all(
        customers.map(async ({ write, read, firstName }) => {
          const { body } = await write
            .post("/api/v1/customers")
            .set(headers)
            .send({
              customer: {
                kind: "person",
                firstName,
                lastName: "Bigint",
                phone: "700005",
                status: "active",
              },
            })
            .expect(201);
          expect(body.id).toEqual(expect.stringMatching(/^[1-9]\d+$/));
          return { read, firstName, id: body.id as string };
        }),
      );
      expect(created.map(({ id }) => id).sort()).toEqual([
        firstId,
        (BigInt(firstId) + 1n).toString(),
      ]);
      await Promise.all(
        created.map(({ read, firstName, id }) =>
          read
            .get(`/api/v1/customers/${id}`)
            .set(headers)
            .expect(200)
            .expect(({ body }) =>
              expect(body).toMatchObject({ id, firstName }),
            ),
        ),
      );
    } finally {
      await Promise.all([first.close(), second?.close()]);
    }
  }, 30000);
});

async function expectDestroyed(
  work: () => Promise<unknown>,
  roles: string[],
  rejects = true,
): Promise<void> {
  const destroyed: string[] = [];
  const original = DataSource.prototype.destroy;
  const spy = jest
    .spyOn(DataSource.prototype, "destroy")
    .mockImplementation(function (this: DataSource) {
      const url =
        this.options.type === "postgres" ? this.options.url : undefined;
      if (typeof url === "string")
        destroyed.push(decodeURIComponent(new URL(url).username));
      return original.call(this);
    });
  try {
    if (rejects) await expect(work()).rejects.toThrow();
    else await expect(work()).resolves.toBeUndefined();
  } finally {
    spy.mockRestore();
  }
  expect(destroyed.sort()).toEqual([...roles].sort());
}
