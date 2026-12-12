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
  OrmStaffAuthAudit,
  OrmStaffAuthStore,
} from "../src/adapters/persistence/staff-auth/orm-store";
import { OrmStaffContextStore } from "../src/adapters/persistence/staff-context/store";
import { runtimeEntities } from "../src/adapters/persistence/orm/runtime-entities";
import { VisitTimelineModule } from "../src/adapters/http/visit-timeline/module";
import { ScopedVisitTimeline } from "../src/adapters/persistence/visit/visit-timeline.repository";
import { VisitTimelineService } from "../src/application/visit-timeline/service";
import { configureApp } from "../src/app";

describe("visit timeline with PostgreSQL and authenticated HTTP", () => {
  jest.setTimeout(60000);
  const role = `timeline_staff_${randomBytes(8).toString("hex")}`;
  const groupedRequest = randomUUID();
  let f: TwoTenantFixture,
    staff: DataSource,
    tenant: DataSource,
    app: INestApplication;
  let token: string,
    deniedToken: string,
    visit: string,
    otherVisit: string,
    foreignVisit: string;
  let roleCreated = false;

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
    const source = { role: "staff" as const, dataSource: staff };
    const auth = new StaffAuthService(
      new OrmStaffAuthStore(source, role),
      new OrmStaffAuthAudit(source, role, f.system),
    );
    const context = new StaffContextService(
      auth,
      new OrmStaffContextStore(source, role),
    );
    await f.owner.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.tenant_id',$2,false),set_config('app.request_id',$3,false),set_config('app.event_time',$4,false),set_config('app.action','fixture',false)",
      [f.system, f.a.id, randomUUID(), new Date().toISOString()],
    );
    await f.owner.query(
      "UPDATE app_user SET password_hash=$1,updated_at=now(),updated_by=$2 WHERE login_name IN ('fixture-A','reader-A')",
      [await hashPassword("ExamplePassword123!"), f.system],
    );
    token = (
      await auth.signIn("fixture-A", "ExamplePassword123!", randomUUID())
    ).accessToken;
    deniedToken = (
      await auth.signIn("reader-A", "ExamplePassword123!", randomUUID())
    ).accessToken;

    const makeVisit = async (t: typeof f.a, plate: string) => {
      await f.owner.query(
        "SELECT set_config('app.tenant_id',$1,false),set_config('app.request_id',$2,false)",
        [t.id, randomUUID()],
      );
      const [customer] = await f.owner.query(
        "INSERT INTO customer (tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','Test','Person','123','active',now(),$2) RETURNING id",
        [t.id, f.system],
      );
      const [vehicle] = await f.owner.query(
        "INSERT INTO vehicle (tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES ($1,$2,$2,'inactive',now(),$3) RETURNING id",
        [t.id, plate, f.system],
      );
      const [user] = await f.owner.query(
        "SELECT app_user_id FROM actor WHERE id=$1",
        [t.actor],
      );
      await f.owner.startTransaction();
      try {
        const [row] = await f.owner.query(
          "INSERT INTO service_visit (tenant_id,location_id,customer_id,vehicle_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by) VALUES ($1,$2,$3,$4,'Test Person',$5,1,'Private complaint','open',now(),$6) RETURNING id",
          [t.id, t.otherLocation, customer.id, vehicle.id, plate, f.system],
        );
        await f.owner.query(
          "INSERT INTO visit_handover (tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES ($1,$2,'dropoff','Private','123',$3,now(),$4)",
          [t.id, row.id, user.app_user_id, f.system],
        );
        await f.owner.commitTransaction();
        return row.id as string;
      } catch (error) {
        await f.owner.rollbackTransaction();
        throw error;
      }
    };
    visit = await makeVisit(f.a, "TIMELINEA1");
    otherVisit = await makeVisit(f.a, "TIMELINEA2");
    foreignVisit = await makeVisit(f.b, "TIMELINEB1");
    const insert = async (
      tenantId: string,
      visitId: string,
      actor: string,
      snapshot: string,
    ) =>
      f.owner.query(
        "INSERT INTO audit_event (tenant_id,visit_id,action,subject_type,subject_id,before_data,after_data,reason,actor_name_snapshot,request_id,created_at,created_by) VALUES ($1,$2,'visit.update_open','service_visit',$2,$3,$4,'private reason',$5,$6,'2020-01-02T00:00:00.123456Z',$7)",
        [
          tenantId,
          visitId,
          { status: "open", phone: "private phone" },
          { status: "closed", complaint: "private complaint" },
          snapshot,
          groupedRequest,
          actor,
        ],
      );
    await insert(f.a.id, visit, f.a.actor, "Historical actor");
    await insert(f.a.id, visit, f.a.actor, "Historical actor");
    await insert(f.a.id, otherVisit, f.a.actor, "Other visit");
    await insert(f.b.id, foreignVisit, f.b.actor, "Foreign tenant");

    const module = await Test.createTestingModule({
      imports: [
        VisitTimelineModule.register(
          new VisitTimelineService(
            new ScopedVisitTimeline(context, {
              role: "tenant",
              dataSource: tenant,
            }),
          ),
        ),
      ],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (staff?.isInitialized) await staff.destroy();
    if (tenant?.isInitialized) await tenant.destroy();
    if (f && roleCreated)
      await f.owner.query(`DROP OWNED BY "${role}"; DROP ROLE "${role}"`);
    if (f) await f.cleanup();
  });
  const get = (path: string, bearer = token, location?: string) =>
    request(app.getHttpServer())
      .get(path)
      .set("Authorization", `Bearer ${bearer}`)
      .set("X-Tenant-Id", f.a.id)
      .set("X-Location-Id", location ?? f.a.location);

  it("scopes before grouping, preserves UTC snapshots, redacts and permits cross-location reads", async () => {
    const path = `/api/v1/visits/${visit}/timeline`;
    const list = await get(
      `${path}?from=2020-01-01T00%3A00%3A00Z&to=2020-01-03T00%3A00%3A00Z`,
    ).expect(200);
    expect(list.body.items).toEqual([
      {
        requestId: groupedRequest,
        createdAt: "2020-01-02T00:00:00.123456Z",
        actorName: "Historical actor",
        eventCount: 2,
        eventTypes: [
          { action: "visit.update_open", subjectType: "service_visit" },
          { action: "visit.update_open", subjectType: "service_visit" },
        ],
      },
    ]);
    const detail = await get(`${path}/${groupedRequest}`).expect(200);
    expect(detail.body.events).toHaveLength(2);
    expect(detail.body.events[0]).toMatchObject({
      before: { status: "open" },
      after: { status: "closed" },
      actorName: "Historical actor",
    });
    expect(JSON.stringify(detail.body)).not.toMatch(
      /private|Other visit|Foreign tenant/i,
    );
    await get(`${path}?to=2020-01-02T00%3A00%3A00.123456Z`).expect(200, {
      items: [],
      nextCursor: null,
    });
  });
  it("rejects absent permission, invalid active location, and foreign visits", async () => {
    await get(`/api/v1/visits/${visit}/timeline`, deniedToken).expect(403);
    await get(
      `/api/v1/visits/${visit}/timeline`,
      token,
      f.a.otherLocation,
    ).expect(403);
    await get(`/api/v1/visits/${foreignVisit}/timeline`).expect(404);
    await get(
      `/api/v1/visits/${foreignVisit}/timeline/${groupedRequest}`,
    ).expect(404);
  });
  it("requires both permissions and rechecks revocation for list and detail", async () => {
    await f.owner.query(
      "SELECT set_config('app.tenant_id',$1,false),set_config('app.request_id',$2,false),set_config('app.event_time',$3,false)",
      [f.a.id, randomUUID(), new Date().toISOString()],
    );
    const grant = (key: string) =>
      f.owner.query(
        "INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [f.a.id, f.a.customRole, key, f.system],
      );
    const path = `/api/v1/visits/${visit}/timeline`;
    await grant("history.read");
    await get(path, deniedToken).expect(403);
    await get(`${path}/${groupedRequest}`, deniedToken).expect(403);
    await grant("visit.read");
    const page = await get(path, deniedToken).query({ limit: "1" }).expect(200);
    expect(page.body.nextCursor).toBeTruthy();
    await get(`${path}/${groupedRequest}`, deniedToken).expect(200);
    await f.owner.query(
      "UPDATE role_permission SET deleted_at=now(),deleted_by=$1 WHERE tenant_id=$2 AND role_id=$3 AND permission_key='history.read'",
      [f.system, f.a.id, f.a.customRole],
    );
    await get(path, deniedToken).expect(403);
    await get(path, deniedToken)
      .query({ limit: "1", cursor: page.body.nextCursor })
      .expect(403);
    await get(`${path}/${groupedRequest}`, deniedToken).expect(403);
  });
  it("continues across an equal-time insertion without repeating or skipping", async () => {
    const requests = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const insert = (id: string) =>
      f.owner.query(
        "INSERT INTO audit_event (tenant_id,visit_id,action,subject_type,subject_id,actor_name_snapshot,request_id,created_at,created_by) VALUES ($1,$2,'visit.update_open','service_visit',$2,'Actor',$3,'2021-01-02T00:00:00.123456Z',$4)",
        [f.a.id, visit, id, f.a.actor],
      );
    for (const id of requests.slice(0, 3)) await insert(id);
    const path = `/api/v1/visits/${visit}/timeline`;
    const query = {
      from: "2021-01-01T00:00:00Z",
      to: "2021-01-03T00:00:00Z",
      limit: "1",
    };
    const first = await get(path).query(query).expect(200);
    expect(first.body.items[0].requestId).toBe(requests[2]);
    expect(first.body.nextCursor).toBeTruthy();
    await insert(requests[3]);
    const second = await get(path)
      .query({ ...query, cursor: first.body.nextCursor })
      .expect(200);
    expect(second.body.items[0].requestId).toBe(requests[1]);
    const third = await get(path)
      .query({ ...query, cursor: second.body.nextCursor })
      .expect(200);
    expect(third.body.items[0].requestId).toBe(requests[0]);
    expect(third.body.nextCursor).toBeNull();
    await get(path)
      .query({
        ...query,
        from: "2021-01-02T00:00:00Z",
        cursor: first.body.nextCursor,
      })
      .expect(400);
    await get(`/api/v1/visits/${otherVisit}/timeline`)
      .query({ ...query, cursor: first.body.nextCursor })
      .expect(400);
    await get(path)
      .query({ ...query, cursor: "not-valid" })
      .expect(400);
  });
  it("retains the stored actor snapshot after membership rename and deactivation", async () => {
    const actionRequest = randomUUID();
    await f.owner.query(
      "INSERT INTO audit_event (tenant_id,visit_id,action,subject_type,subject_id,before_data,after_data,actor_name_snapshot,request_id,created_at,created_by) VALUES ($1,$2,'visit.update_open','service_visit',$2,$3,$4,'Original reader',$5,'2020-01-02T00:00:00.123456Z',$6)",
      [
        f.a.id,
        visit,
        { status: "open" },
        { status: "closed" },
        actionRequest,
        f.a.readerActor,
      ],
    );
    await f.owner.query(
      "SELECT set_config('app.tenant_id',$1,false),set_config('app.request_id',$2,false),set_config('app.event_time',$3,false)",
      [f.a.id, randomUUID(), new Date().toISOString()],
    );
    const changed = await f.owner.query(
      "UPDATE tenant_membership SET display_name='Renamed reader',status='inactive',updated_at=now(),updated_by=$1 WHERE tenant_id=$2 AND user_id=(SELECT app_user_id FROM actor WHERE id=$3) RETURNING display_name,status",
      [f.system, f.a.id, f.a.readerActor],
    );
    expect(changed[0]).toEqual([
      { display_name: "Renamed reader", status: "inactive" },
    ]);
    const detail = await get(
      `/api/v1/visits/${visit}/timeline/${actionRequest}`,
    ).expect(200);
    expect(detail.body.actorName).toBe("Original reader");
    expect(detail.body.events[0].actorName).toBe("Original reader");
  });
});
