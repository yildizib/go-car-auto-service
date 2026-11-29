import "reflect-metadata";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { DataSource } from "typeorm";
import request from "supertest";
import { configureApp } from "../src/app";
import { SupportSessionsModule } from "../src/adapters/http/support-sessions/module";
import { AuditInspectionModule } from "../src/adapters/http/audit-inspection/module";
import { SupportSessionsService } from "../src/application/support-sessions/service";
import { AuditInspectionService } from "../src/application/audit-inspection/service";
import { StaffAuthService } from "../src/application/staff-auth/service";
import { StaffContextService } from "../src/application/staff-context/service";
import { OrmSupportSessions } from "../src/adapters/persistence/support-sessions/orm-support-sessions";
import { OrmSupportRead } from "../src/adapters/persistence/support-read/orm-support-read";
import { ScopedAuditInspection } from "../src/adapters/persistence/audit-inspection/audit.repository";
import { provisionSupportRole } from "../src/adapters/persistence/provision-support-role";
import { provisionSupportLifecycleRole } from "../src/adapters/persistence/provision-support-lifecycle-role";
import {
  createSupportLifecycleSource,
  createSupportSource,
  ScopedDataSource,
} from "../src/adapters/persistence/orm/runtime-sources";
import { runtimeEntities } from "../src/adapters/persistence/orm/runtime-entities";
import {
  OrmStaffAuthAudit,
  OrmStaffAuthStore,
} from "../src/adapters/persistence/staff-auth/orm-store";
import { OrmStaffContextStore } from "../src/adapters/persistence/staff-context/store";
import { hashPassword } from "../src/domain/staff-auth/password";
import { hashToken, newToken } from "../src/domain/platform-auth/crypto";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

describe("support sessions through restricted PostgreSQL HTTP", () => {
  jest.setTimeout(90000);
  const suffix = randomBytes(7).toString("hex");
  const supportRole = `ge107_read_${suffix}`;
  const lifecycleRole = `ge107_life_${suffix}`;
  const staffRole = `ge107_staff_${suffix}`;
  const supportPassword = "SupportReadTestPassword123";
  const lifecyclePassword = "SupportLifeTestPassword123";
  const staffPassword = "SupportStaffTestPassword123";
  const token = newToken();
  let fixture: TwoTenantFixture;
  let support: ScopedDataSource<"support">;
  let lifecycle: ScopedDataSource<"supportLifecycle">;
  let staffDb: DataSource, tenantDb: DataSource, app: INestApplication;
  let platformActor: string, staffToken: string, otherStaffToken: string;
  let supportCreated = false,
    lifecycleCreated = false,
    staffCreated = false;

  beforeAll(async () => {
    const base = process.env.TEST_DATABASE_URL;
    if (!base)
      throw new Error("TEST_DATABASE_URL must name a disposable database");
    fixture = await createTwoTenantFixture(base);
    const ownerUrl = new URL(base);
    ownerUrl.searchParams.set("options", `-c search_path=${fixture.schema}`);
    await provisionSupportRole(
      ownerUrl.toString(),
      supportRole,
      supportPassword,
      [lifecycleRole, staffRole, "tenant", "platform", "worker"],
      [
        lifecyclePassword,
        staffPassword,
        "tenant-pass",
        "platform-pass",
        "worker-pass",
      ],
    );
    supportCreated = true;
    await provisionSupportLifecycleRole(
      ownerUrl.toString(),
      lifecycleRole,
      lifecyclePassword,
      [supportRole, staffRole, "tenant", "platform", "directory", "worker"],
      [
        supportPassword,
        staffPassword,
        "tenant-pass",
        "platform-pass",
        "directory-pass",
        "worker-pass",
      ],
    );
    lifecycleCreated = true;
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
          TENANT_DB_PASSWORD: "TenantSupportTestPassword123",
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
      "INSERT INTO platform_admin(login_name,password_hash,status,created_at,created_by) VALUES ('support-http','hash','active',now(),$1) RETURNING id",
      [fixture.system],
    );
    const [actor] = await fixture.owner.query(
      "INSERT INTO actor(kind,platform_admin_id,created_at) VALUES ('platform_admin',$1,now()) RETURNING id",
      [admin.id],
    );
    platformActor = actor.id as string;
    await fixture.owner.query(
      "INSERT INTO platform_session(platform_admin_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES ($1,'support-http-refresh',$2,clock_timestamp()+interval '1 hour',clock_timestamp()+interval '2 hours',now(),$3)",
      [admin.id, hashToken(token), fixture.system],
    );
    const readUrl = new URL(ownerUrl);
    readUrl.username = supportRole;
    readUrl.password = supportPassword;
    readUrl.searchParams.set("application_name", supportRole);
    support = await createSupportSource(readUrl.toString(), supportRole);
    const lifecycleUrl = new URL(ownerUrl);
    lifecycleUrl.username = lifecycleRole;
    lifecycleUrl.password = lifecyclePassword;
    lifecycle = await createSupportLifecycleSource(
      lifecycleUrl.toString(),
      lifecycleRole,
    );
    const staffUrl = new URL(ownerUrl);
    staffUrl.username = staffRole;
    staffUrl.password = staffPassword;
    staffDb = new DataSource({
      type: "postgres",
      url: staffUrl.toString(),
      entities: [...runtimeEntities.staff],
    });
    tenantDb = new DataSource({
      type: "postgres",
      url: fixture.pool.options.connectionString,
      entities: [...runtimeEntities.tenant],
      extra: { options: `-c search_path=${fixture.schema}` },
    });
    await staffDb.initialize();
    await tenantDb.initialize();
    const staff = { role: "staff" as const, dataSource: staffDb };
    const auth = new StaffAuthService(
      new OrmStaffAuthStore(staff, staffRole),
      new OrmStaffAuthAudit(staff, staffRole, fixture.system),
    );
    const context = new StaffContextService(
      auth,
      new OrmStaffContextStore(staff, staffRole),
    );
    await fixture.owner.query(
      "SELECT set_config('app.tenant_id',$1,false),set_config('app.event_time',$2,false)",
      [fixture.a.id, new Date().toISOString()],
    );
    await fixture.owner.query(
      "UPDATE app_user SET password_hash=$1,updated_at=now(),updated_by=$2 WHERE login_name IN ('fixture-A','fixture-B')",
      [await hashPassword("ExamplePassword123!"), fixture.system],
    );
    staffToken = (
      await auth.signIn("fixture-A", "ExamplePassword123!", randomUUID())
    ).accessToken;
    otherStaffToken = (
      await auth.signIn("fixture-B", "ExamplePassword123!", randomUUID())
    ).accessToken;
    const module = await Test.createTestingModule({
      imports: [
        SupportSessionsModule.register(
          new SupportSessionsService(
            new OrmSupportSessions(lifecycle, lifecycleRole),
            new OrmSupportRead(support, supportRole),
          ),
        ),
        AuditInspectionModule.register(
          new AuditInspectionService(
            new ScopedAuditInspection(context, {
              role: "tenant",
              dataSource: tenantDb,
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
    if (support?.dataSource.isInitialized) await support.dataSource.destroy();
    if (lifecycle?.dataSource.isInitialized)
      await lifecycle.dataSource.destroy();
    if (staffDb?.isInitialized) await staffDb.destroy();
    if (tenantDb?.isInitialized) await tenantDb.destroy();
    if (fixture) {
      for (const role of [
        supportCreated ? supportRole : null,
        lifecycleCreated ? lifecycleRole : null,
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
  function platform(method: "get" | "post", path: string) {
    const server = request(app.getHttpServer());
    return server[method](`/api/v1/platform/support-sessions${path}`).set(
      "Authorization",
      `Bearer ${token}`,
    );
  }
  function audit(
    path: string,
    tenant = fixture.a.id,
    location = fixture.a.location,
    auth = staffToken,
  ) {
    return request(app.getHttpServer())
      .get(`/api/v1/audit${path}`)
      .set("Authorization", `Bearer ${auth}`)
      .set("X-Tenant-Id", tenant)
      .set("X-Location-Id", location);
  }
  async function open(reason: string) {
    return (
      await platform("post", "")
        .send({ tenantId: fixture.a.id, reason, durationMinutes: 15 })
        .expect(201)
    ).body as { id: string };
  }
  async function auditEvents(requestId: string) {
    return fixture.owner.query(
      "SELECT id,tenant_id,support_session_id,created_by,reason FROM audit_event WHERE request_id=$1 AND action='support.read'",
      [requestId],
    );
  }

  it("opens, lists, reads and ends, exposing the committed support audit only to the correct tenant", async () => {
    const opened = await open("Investigate customer report");
    const listed = await platform(
      "get",
      `?tenantId=${fixture.a.id}&limit=25&offset=0`,
    ).expect(200);
    expect(listed.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: opened.id,
          tenantId: fixture.a.id,
          reason: "Investigate customer report",
          endedAt: null,
        }),
      ]),
    );
    const summary = await platform("get", `/${opened.id}/summary`).expect(200);
    expect(summary.body).toEqual({
      id: fixture.a.id,
      name: "A",
      status: "active",
      defaultLocale: "en",
    });
    const requestId = summary.headers["x-request-id"] as string;
    const rows = await auditEvents(requestId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      tenant_id: fixture.a.id,
      support_session_id: opened.id,
      created_by: platformActor,
      reason: "Investigate customer report",
    });
    const inspected = await audit(`/${rows[0].id}`).expect(200);
    expect(inspected.body).toMatchObject({
      id: rows[0].id,
      actorId: platformActor,
      actorName: "support-http",
      action: "support.read",
      subjectType: "tenant",
      subjectId: fixture.a.id,
      supportSessionId: opened.id,
      reason: "Investigate customer report",
      requestId,
    });
    const list = await audit(`?requestId=${requestId}`).expect(200);
    expect(list.body.items).toEqual([inspected.body]);
    await audit(
      `/${rows[0].id}`,
      fixture.b.id,
      fixture.b.location,
      otherStaffToken,
    ).expect(404);
    await platform("post", `/${opened.id}/end`).expect(201);
    const denied = await platform("get", `/${opened.id}/summary`).expect(503);
    expect(denied.body).not.toHaveProperty("name");
    expect(await auditEvents(denied.headers["x-request-id"])).toHaveLength(0);
  });

  it("does not disclose a summary or commit an event for an expired session", async () => {
    const opened = await open("Expiry regression");
    const now = new Date().toISOString();
    await fixture.owner.query(
      "SELECT set_config('app.tenant_id',$1,false),set_config('app.actor_id',$2,false),set_config('app.request_id',$3,false),set_config('app.event_time',$4,false),set_config('app.action','fixture.expire',false)",
      [fixture.a.id, fixture.system, randomUUID(), now],
    );
    await fixture.owner.query(
      "UPDATE support_session SET expires_at=clock_timestamp()-interval '1 second',updated_at=$1,updated_by=$2 WHERE id=$3",
      [now, fixture.system, opened.id],
    );
    const denied = await platform("get", `/${opened.id}/summary`).expect(503);
    expect(denied.body).not.toHaveProperty("name");
    expect(await auditEvents(denied.headers["x-request-id"])).toHaveLength(0);
  });

  it("rejects a summary waiting on an end transition", async () => {
    const opened = await open("Concurrent end regression");
    const now = new Date().toISOString();
    await fixture.owner.query(
      "SELECT set_config('app.tenant_id',$1,false),set_config('app.actor_id',$2,false),set_config('app.request_id',$3,false),set_config('app.event_time',$4,false),set_config('app.action','fixture.end',false)",
      [fixture.a.id, fixture.system, randomUUID(), now],
    );
    await fixture.owner.startTransaction();
    let pending: Promise<request.Response> | undefined;
    try {
      await fixture.owner.query(
        "UPDATE support_session SET ended_at=clock_timestamp(),updated_at=$1,updated_by=$2 WHERE id=$3",
        [now, fixture.system, opened.id],
      );
      pending = platform("get", `/${opened.id}/summary`).then(
        (result) => result,
      );
      let waiting = false;
      for (let attempt = 0; attempt < 100 && !waiting; attempt++) {
        await fixture.owner.query("SELECT pg_stat_clear_snapshot()");
        const [row] = await fixture.owner.query(
          "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock') AS waiting",
          [supportRole],
        );
        waiting = row.waiting === true;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(waiting).toBe(true);
      await fixture.owner.commitTransaction();
      const denied = await pending;
      expect(denied.status).toBe(503);
      expect(denied.body).not.toHaveProperty("name");
      expect(await auditEvents(denied.headers["x-request-id"])).toHaveLength(0);
    } finally {
      if (fixture.owner.isTransactionActive)
        await fixture.owner.rollbackTransaction();
      if (pending) await pending;
    }
  });

  it("fails closed if the audit event cannot be inserted", async () => {
    const opened = await open("Audit failure regression");
    await fixture.owner.query(
      "ALTER TABLE audit_event ADD CONSTRAINT ge107_reject_support_read CHECK (action <> 'support.read') NOT VALID",
    );
    try {
      const denied = await platform("get", `/${opened.id}/summary`).expect(503);
      expect(denied.body).toMatchObject({
        statusCode: 503,
        message: "Service unavailable",
      });
      expect(denied.body).not.toHaveProperty("name");
      expect(JSON.stringify(denied.body)).not.toContain(
        "ge107_reject_support_read",
      );
      expect(await auditEvents(denied.headers["x-request-id"])).toHaveLength(0);
    } finally {
      await fixture.owner.query(
        "ALTER TABLE audit_event DROP CONSTRAINT ge107_reject_support_read",
      );
    }
  });
});
