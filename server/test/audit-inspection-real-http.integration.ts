import "reflect-metadata";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { DataSource } from "typeorm";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";
import { hashPassword } from "../src/domain/staff-auth/password";
import { StaffAuthService } from "../src/application/staff-auth/service";
import { StaffContextService } from "../src/application/staff-context/service";
import {
  OrmStaffAuthStore,
  OrmStaffAuthAudit,
} from "../src/adapters/persistence/staff-auth/orm-store";
import { OrmStaffContextStore } from "../src/adapters/persistence/staff-context/store";
import { runtimeEntities } from "../src/adapters/persistence/orm/runtime-entities";
import { AuditInspectionModule } from "../src/adapters/http/audit-inspection/module";
import { AuditInspectionService } from "../src/application/audit-inspection/service";
import { ScopedAuditInspection } from "../src/adapters/persistence/audit-inspection/audit.repository";
import { configureApp } from "../src/app";

describe("real authenticated audit HTTP flow", () => {
  let f: TwoTenantFixture,
    app: INestApplication,
    staff: DataSource,
    tenant: DataSource,
    token: string,
    deniedToken: string;
  const requestId = randomUUID();
  let first: string,
    second: string,
    foreign: string,
    global: string,
    supportEvent: string,
    supportSession: string;
  const role = `tpl_staff_${randomBytes(8).toString("hex")}`;
  let roleCreated = false;
  jest.setTimeout(60000);
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url) throw new Error("TEST_DATABASE_URL required");
    f = await createTwoTenantFixture(url);
    execFileSync(
      process.execPath,
      ["dist/adapters/persistence/staff-auth/provision-staff-role.js"],
      {
        env: {
          ...process.env,
          DATABASE_URL: url,
          PGOPTIONS: `-c search_path=${f.schema}`,
          STAFF_AUTH_DB_ROLE: role,
          STAFF_AUTH_DB_PASSWORD: "StaffTestPassword1234",
          TENANT_DB_PASSWORD: "TenantTestPassword1234",
        },
        stdio: "pipe",
      },
    );
    roleCreated = true;
    const login = new URL(url);
    login.username = role;
    login.password = "StaffTestPassword1234";
    staff = new DataSource({
      type: "postgres",
      url: login.toString(),
      entities: [...runtimeEntities.staff],
      extra: { options: `-c search_path=${f.schema}` },
    });
    tenant = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities: [...runtimeEntities.tenant],
      extra: { options: `-c search_path=${f.schema}` },
    });
    await staff.initialize();
    await tenant.initialize();
    const staffSource = { role: "staff" as const, dataSource: staff };
    const auth = new StaffAuthService(
      new OrmStaffAuthStore(staffSource, role),
      new OrmStaffAuthAudit(staffSource, role, f.system),
    );
    const context = new StaffContextService(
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
    token = (
      await auth.signIn("fixture-A", "ExamplePassword123!", randomUUID())
    ).accessToken;
    await f.owner.query(
      "UPDATE app_user SET password_hash=$1,updated_at=now(),updated_by=$2 WHERE login_name='reader-A'",
      [await hashPassword("ExamplePassword123!"), f.system],
    );
    deniedToken = (
      await auth.signIn("reader-A", "ExamplePassword123!", randomUUID())
    ).accessToken;
    const insert = async (
      tenantId: string | null,
      location: string | null,
      action: string,
      actor: string,
    ) =>
      (
        await f.owner.query(
          `INSERT INTO audit_event(tenant_id,location_id,action,subject_type,subject_id,before_data,after_data,reason,actor_name_snapshot,request_id,created_at,created_by)
         VALUES ($1,$2,$3,'fixture_subject',42,$4,$5,'fixture reason','Test Actor',$6,'2026-01-02T00:00:00.123456Z',$7) RETURNING id`,
          [
            tenantId,
            location,
            action,
            JSON.stringify({
              status: "oldneedle",
              token: "secrettoken",
              nested: { name: "nestedneedle" },
            }),
            JSON.stringify({ display_name: "newneedle", credential: "secret" }),
            requestId,
            actor,
          ],
        )
      )[0].id as string;
    first = await insert(f.a.id, f.a.otherLocation, "audit.fixture", f.a.actor);
    second = await insert(
      f.a.id,
      f.a.otherLocation,
      "audit.fixture",
      f.a.actor,
    );
    foreign = await insert(f.b.id, f.b.location, "audit.fixture", f.b.actor);
    global = await insert(null, null, "audit.fixture", f.system);
    const admin = (
      await f.owner.query(
        "INSERT INTO platform_admin(login_name,password_hash,status,created_at,created_by) VALUES ('audit-support','hash','active',now(),$1) RETURNING id",
        [f.system],
      )
    )[0].id as string;
    supportSession = (
      await f.owner.query(
        "INSERT INTO support_session(tenant_id,platform_admin_id,reason,expires_at,created_at,created_by) VALUES ($1,$2,'investigation',clock_timestamp()+interval '1 hour',now(),$3) RETURNING id",
        [f.a.id, admin, f.system],
      )
    )[0].id as string;
    supportEvent = (
      await f.owner.query(
        "INSERT INTO audit_event(tenant_id,support_session_id,action,subject_type,subject_id,reason,actor_name_snapshot,request_id,created_at,created_by) VALUES ($1,$2,'support.read','tenant',$1,'investigation','Support',$3,now(),$4) RETURNING id",
        [f.a.id, supportSession, randomUUID(), f.system],
      )
    )[0].id as string;
    const module = await Test.createTestingModule({
      imports: [
        AuditInspectionModule.register(
          new AuditInspectionService(
            new ScopedAuditInspection(context, {
              role: "tenant",
              dataSource: tenant,
            }),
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
    if (staff?.isInitialized) await staff.destroy();
    if (tenant?.isInitialized) await tenant.destroy();
    if (f) {
      if (roleCreated) {
        await f.owner.query(`DROP OWNED BY ${role}`);
        await f.owner.query(`DROP ROLE ${role}`);
      }
      await f.cleanup();
    }
  });
  it("lists tenant events and rejects cross-tenant detail", async () => {
    const selected = (r: request.Test) =>
      r
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Id", f.a.id)
        .set("X-Location-Id", f.a.location);
    const page = await selected(
      request(app.getHttpServer()).get("/api/v1/audit?limit=5&offset=0"),
    ).expect(200);
    expect(page.headers["cache-control"]).toBe("no-store");
    expect(page.body.items.length).toBeGreaterThan(0);
    const detail = await selected(
      request(app.getHttpServer()).get(
        `/api/v1/audit/${page.body.items[0].id}`,
      ),
    ).expect(200);
    expect(detail.body.id).toBe(page.body.items[0].id);
    await selected(
      request(app.getHttpServer()).get("/api/v1/audit?from=bad"),
    ).expect(400);
    await selected(
      request(app.getHttpServer()).get("/api/v1/audit?before=unlikely-secret"),
    ).expect(200);
    for (const id of [foreign, global])
      await selected(
        request(app.getHttpServer()).get(`/api/v1/audit/${id}`),
      ).expect(404);
  });
  it("enforces permission and protects immutable rows", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/audit")
      .set("Authorization", `Bearer ${deniedToken}`)
      .set("X-Tenant-Id", f.a.id)
      .set("X-Location-Id", f.a.location)
      .expect(403);
    await expect(
      f.pool.query("UPDATE audit_event SET action='changed' WHERE id=$1", [
        first,
      ]),
    ).rejects.toThrow();
    await expect(
      f.pool.query("DELETE FROM audit_event WHERE id=$1", [first]),
    ).rejects.toThrow();
  });
  it("exposes a tenant-scoped support read", async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/audit/${supportEvent}`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Tenant-Id", f.a.id)
      .set("X-Location-Id", f.a.location)
      .expect(200);
    expect(response.body).toMatchObject({
      action: "support.read",
      supportSessionId: supportSession,
      reason: "investigation",
    });
  });
  it("filters tenant-wide events using only allowed projections and stable tie ordering", async () => {
    const selected = (r: request.Test) =>
      r
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Id", f.a.id)
        .set("X-Location-Id", f.a.location);
    const list = (query: Record<string, string | undefined>) =>
      selected(request(app.getHttpServer()).get("/api/v1/audit").query(query));
    const base = { action: "audit.fixture" };
    const all = await list(base).expect(200);
    expect(all.body.items.map((item: { id: string }) => item.id)).toEqual([
      second,
      first,
    ]);
    expect(all.body.items[0].locationId).toBe(f.a.otherLocation);
    expect(all.body.items[0].createdAt).toBe("2026-01-02T00:00:00.123456Z");
    const detail = await selected(
      request(app.getHttpServer()).get(`/api/v1/audit/${second}`),
    ).expect(200);
    expect(detail.body.createdAt).toBe("2026-01-02T00:00:00.123456Z");
    expect(all.body.items[0].beforeData).not.toHaveProperty("token");
    expect(all.body.items[0].afterData).not.toHaveProperty("credential");
    for (const filter of [
      { actorId: f.a.actor },
      { from: "2026-01-02T03:00:00.123456+03:00" },
      { to: "2026-01-02T00:00:00.123457Z" },
      { locationId: f.a.otherLocation },
      { subjectType: "fixture_subject" },
      { subjectId: "42" },
      { reason: "fixture reason" },
      { before: "oldneedle" },
      { after: "newneedle" },
      { requestId },
    ]) {
      const response = await list({ ...base, ...filter }).expect(200);
      expect(
        response.body.items.map((item: { id: string }) => item.id),
      ).toEqual([second, first]);
    }
    for (const filter of [
      { before: "secrettoken" },
      { before: "nestedneedle" },
      { locationId: f.a.location },
      { to: "2026-01-02T00:00:00.123456Z" },
    ]) {
      const response = await list({ ...base, ...filter }).expect(200);
      expect(response.body.items).toEqual([]);
    }
    const page = await list({ ...base, limit: "1", offset: "1" }).expect(200);
    expect(page.body.items.map((item: { id: string }) => item.id)).toEqual([
      first,
    ]);
    for (const query of [
      { limit: "0" },
      { limit: "101" },
      { offset: "1000001" },
    ])
      await list(query).expect(400);
  });
});
