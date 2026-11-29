import "reflect-metadata";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { DataSource } from "typeorm";
import request from "supertest";
import { configureApp } from "../src/app";
import { AppointmentService } from "../src/application/appointment/service";
import { ScopedAppointments } from "../src/adapters/persistence/appointment/scoped-appointments";
import { AppointmentModule } from "../src/adapters/http/appointment/module";
import { StaffAuthService } from "../src/application/staff-auth/service";
import { StaffContextService } from "../src/application/staff-context/service";
import { hashPassword } from "../src/domain/staff-auth/password";
import {
  OrmStaffAuthAudit,
  OrmStaffAuthStore,
} from "../src/adapters/persistence/staff-auth/orm-store";
import { OrmStaffContextStore } from "../src/adapters/persistence/staff-context/store";
import { runtimeEntities } from "../src/adapters/persistence/orm/runtime-entities";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

describe("appointment API on restricted PostgreSQL", () => {
  jest.setTimeout(60000);
  let f: TwoTenantFixture,
    staffDb: DataSource,
    tenantDb: DataSource,
    app: INestApplication;
  let tokenA: string, tokenB: string, readerToken: string;
  const role = `appointment_staff_${randomBytes(8).toString("hex")}`;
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
          TENANT_DB_PASSWORD: "TestOnlyPassword1234",
        },
        stdio: "pipe",
      },
    );
    roleCreated = true;
    const login = new URL(url);
    login.username = role;
    login.password = "StaffTestPassword1234";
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
    const staff = { role: "staff" as const, dataSource: staffDb };
    const auth = new StaffAuthService(
      new OrmStaffAuthStore(staff, role),
      new OrmStaffAuthAudit(staff, role, f.system),
    );
    const context = new StaffContextService(
      auth,
      new OrmStaffContextStore(staff, role),
    );
    await f.owner.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.tenant_id',$2,false),set_config('app.request_id',$3,false),set_config('app.event_time',$4,false),set_config('app.action','fixture',false)",
      [f.system, f.a.id, randomUUID(), new Date().toISOString()],
    );
    const hash = await hashPassword("ExamplePassword123!");
    await f.owner.query(
      "UPDATE app_user SET password_hash=$1,updated_at=now(),updated_by=$2 WHERE login_name IN ('fixture-A','fixture-B','reader-A')",
      [hash, f.system],
    );
    const member = (
      await f.owner.query(
        "SELECT m.id FROM tenant_membership m JOIN actor a ON a.app_user_id=m.user_id WHERE m.tenant_id=$1 AND a.id=$2",
        [f.a.id, f.a.actor],
      )
    )[0].id;
    await f.owner.query(
      "INSERT INTO membership_location (tenant_id,membership_id,location_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
      [f.a.id, member, f.a.otherLocation, f.system],
    );
    for (const key of [
      "appointment.read",
      "appointment.create",
      "appointment.update",
      "appointment.cancel",
    ])
      await f.owner.query(
        "INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [f.a.id, f.a.customRole, key, f.system],
      );
    tokenA = (
      await auth.signIn("fixture-A", "ExamplePassword123!", randomUUID())
    ).accessToken;
    tokenB = (
      await auth.signIn("fixture-B", "ExamplePassword123!", randomUUID())
    ).accessToken;
    readerToken = (
      await auth.signIn("reader-A", "ExamplePassword123!", randomUUID())
    ).accessToken;
    const module = await Test.createTestingModule({
      imports: [
        AppointmentModule.register(
          new AppointmentService(
            new ScopedAppointments(context, {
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
    if (staffDb?.isInitialized) await staffDb.destroy();
    if (tenantDb?.isInitialized) await tenantDb.destroy();
    if (f) {
      if (roleCreated) {
        await f.owner.query(`DROP OWNED BY ${role}`);
        await f.owner.query(`DROP ROLE ${role}`);
      }
      await f.cleanup();
    }
  });
  function api(
    method: "get" | "post" | "patch",
    path: string,
    token = tokenA,
    tenant = f.a.id,
    location = f.a.location,
  ) {
    const agent = request(app.getHttpServer());
    return agent[method](path)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Tenant-Id", tenant)
      .set("X-Location-Id", location);
  }
  const appointment = {
    contactName: "Alex",
    contactPhone: "123",
    reason: "Service",
    plateHint: "GB / 12",
    scheduledAt: "2026-11-26T11:30:00.123456+03:00",
  };
  it("round trips microseconds, filters by location/date and enforces state and version", async () => {
    const created = await api("post", "/api/v1/appointments")
      .send({ appointment })
      .expect(201);
    const id = created.body.id as string;
    expect(created.body).toEqual(
      expect.objectContaining({
        scheduledAt: "2026-11-26T08:30:00.123456Z",
        status: "scheduled",
        version: "1",
        updatedAt: null,
      }),
    );
    const [metadata] = await f.owner.query(
      `SELECT to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created,created_by FROM appointment WHERE id=$1`,
      [id],
    );
    expect(created.body.createdAt).toBe(metadata.created);
    expect(metadata.created_by).toBe(f.a.actor);
    const events = await f.owner.query(
      "SELECT created_by FROM audit_event WHERE tenant_id=$1 AND subject_type='appointment' AND subject_id=$2 AND request_id=$3",
      [f.a.id, id, created.headers["x-request-id"]],
    );
    expect(events).toEqual([{ created_by: f.a.actor }]);
    const list = await api(
      "get",
      `/api/v1/appointments?locationId=${f.a.location}&from=2026-11-26T08%3A30%3A00Z&to=2026-11-26T08%3A30%3A01Z`,
    ).expect(200);
    expect(list.body.items.map((item: { id: string }) => item.id)).toContain(
      id,
    );
    const other = await api(
      "get",
      `/api/v1/appointments?locationId=${f.a.otherLocation}`,
    ).expect(200);
    expect(
      other.body.items.map((item: { id: string }) => item.id),
    ).not.toContain(id);
    await api(
      "get",
      `/api/v1/appointments/${id}`,
      tokenA,
      f.a.id,
      f.a.otherLocation,
    ).expect(200);
    await api(
      "get",
      `/api/v1/appointments/${id}`,
      tokenB,
      f.b.id,
      f.b.location,
    ).expect(404);
    await api(
      "patch",
      `/api/v1/appointments/${id}`,
      tokenA,
      f.a.id,
      f.a.otherLocation,
    )
      .send({ version: "1", appointment })
      .expect(404);
    const changed = await api("patch", `/api/v1/appointments/${id}`)
      .send({
        version: "1",
        appointment: {
          ...appointment,
          scheduledAt: "2026-11-26T08:30:00.654321Z",
        },
      })
      .expect(200);
    expect(changed.body).toEqual(
      expect.objectContaining({
        version: "2",
        scheduledAt: "2026-11-26T08:30:00.654321Z",
      }),
    );
    await api("patch", `/api/v1/appointments/${id}`)
      .send({ version: "1", appointment })
      .expect(409);
    const canceled = await api("post", `/api/v1/appointments/${id}/cancel`)
      .send({ version: "2" })
      .expect(201);
    expect(canceled.body).toEqual(
      expect.objectContaining({
        status: "canceled",
        version: "3",
        scheduledAt: "2026-11-26T08:30:00.654321Z",
      }),
    );
    await api("patch", `/api/v1/appointments/${id}`)
      .send({ version: "3", appointment })
      .expect(409);
    await api("post", `/api/v1/appointments/${id}/cancel`)
      .send({ version: "3" })
      .expect(409);
    const [row] = await f.owner.query(
      `SELECT to_char(scheduled_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS instant, deleted_at FROM appointment WHERE id=$1`,
      [id],
    );
    expect(row).toEqual({
      instant: "2026-11-26T08:30:00.654321Z",
      deleted_at: null,
    });
    expect(
      (await api("get", `/api/v1/appointments/${id}`).expect(200)).body.status,
    ).toBe("canceled");
  });
  it("rejects ordinary update and cancellation after conversion without changing the row", async () => {
    const created = await api("post", "/api/v1/appointments")
      .send({ appointment })
      .expect(201);
    const id = created.body.id as string;
    const [customer] = await f.owner.query(
      "INSERT INTO customer (tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','Alex','Fixture','123','active',now(),$2) RETURNING id",
      [f.a.id, f.system],
    );
    const [actor] = await f.owner.query(
      "SELECT app_user_id FROM actor WHERE id=$1",
      [f.a.actor],
    );
    await f.owner.startTransaction();
    try {
      const [vehicle] = await f.owner.query(
        "INSERT INTO vehicle (tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES ($1,'CONVERTED-24','CONVERTED24','active',now(),$2) RETURNING id",
        [f.a.id, f.system],
      );
      await f.owner.query(
        "INSERT INTO vehicle_customer (tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES ($1,$2,$3,now(),now(),$4)",
        [f.a.id, vehicle.id, customer.id, f.system],
      );
      const [visit] = await f.owner.query(
        "INSERT INTO service_visit (tenant_id,location_id,customer_id,vehicle_id,appointment_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by) VALUES ($1,$2,$3,$4,$5,'Alex Fixture','CONVERTED-24',1,'Service','open',now(),$6) RETURNING id",
        [f.a.id, f.a.location, customer.id, vehicle.id, id, f.system],
      );
      await f.owner.query(
        "INSERT INTO visit_handover (tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES ($1,$2,'dropoff','Alex','123',$3,now(),$4)",
        [f.a.id, visit.id, actor.app_user_id, f.system],
      );
      await f.owner.query(
        "UPDATE appointment SET status='converted',version=version+1,updated_at=now(),updated_by=$1 WHERE tenant_id=$2 AND id=$3 AND status='scheduled'",
        [f.system, f.a.id, id],
      );
      await f.owner.commitTransaction();
    } catch (error) {
      await f.owner.rollbackTransaction();
      throw error;
    }
    const snapshot = async () =>
      (
        await f.owner.query(
          "SELECT to_jsonb(a) AS row FROM appointment a WHERE tenant_id=$1 AND id=$2",
          [f.a.id, id],
        )
      )[0].row;
    const before = await snapshot();
    expect(before).toEqual(
      expect.objectContaining({ status: "converted", version: 2 }),
    );
    await api("patch", `/api/v1/appointments/${id}`)
      .send({
        version: "2",
        appointment: { ...appointment, reason: "Attempted change" },
      })
      .expect(409);
    expect(await snapshot()).toEqual(before);
    await api("post", `/api/v1/appointments/${id}/cancel`)
      .send({ version: "2" })
      .expect(409);
    expect(await snapshot()).toEqual(before);
  });
  it("serializes concurrent updates and exposes the OpenAPI routes", async () => {
    const created = await api("post", "/api/v1/appointments")
      .send({ appointment })
      .expect(201);
    const id = created.body.id as string;
    const results = await Promise.all(
      ["First", "Second"].map((reason) =>
        api("patch", `/api/v1/appointments/${id}`).send({
          version: "1",
          appointment: { ...appointment, reason },
        }),
      ),
    );
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    const detail = await api("get", `/api/v1/appointments/${id}`).expect(200);
    expect(detail.body.version).toBe("2");
    const spec = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    expect(Object.keys(spec.body.paths["/api/v1/appointments"])).toEqual(
      expect.arrayContaining(["get", "post"]),
    );
    expect(Object.keys(spec.body.paths["/api/v1/appointments/{id}"])).toEqual(
      expect.arrayContaining(["get", "patch"]),
    );
    expect(
      spec.body.paths["/api/v1/appointments/{id}/cancel"].post,
    ).toBeDefined();
  });
  it("rejects invalid timestamps and enforces operation permissions", async () => {
    for (const scheduledAt of [
      "2026-11-26T11:30:00",
      "2026-02-29T11:30:00Z",
      "2026-11-26T11:30:00.1234567Z",
    ])
      await api("post", "/api/v1/appointments")
        .send({ appointment: { ...appointment, scheduledAt } })
        .expect(400);
    const created = await api("post", "/api/v1/appointments")
      .send({ appointment })
      .expect(201);
    for (const [key, method, path, body] of [
      [
        "appointment.read",
        "get",
        `/api/v1/appointments/${created.body.id}`,
        null,
      ],
      ["appointment.create", "post", "/api/v1/appointments", { appointment }],
      [
        "appointment.update",
        "patch",
        `/api/v1/appointments/${created.body.id}`,
        { version: "1", appointment },
      ],
      [
        "appointment.cancel",
        "post",
        `/api/v1/appointments/${created.body.id}/cancel`,
        { version: "1" },
      ],
    ] as const) {
      await f.owner.query(
        "UPDATE role_permission SET deleted_at=now(),deleted_by=$1,updated_at=now(),updated_by=$1 WHERE tenant_id=$2 AND role_id=$3 AND permission_key=$4",
        [f.system, f.a.id, f.a.customRole, key],
      );
      const req = api(method, path, readerToken);
      await (body ? req.send(body) : req).expect(403);
      await f.owner.query(
        "UPDATE role_permission SET deleted_at=NULL,deleted_by=NULL,updated_at=now(),updated_by=$1 WHERE tenant_id=$2 AND role_id=$3 AND permission_key=$4",
        [f.system, f.a.id, f.a.customRole, key],
      );
    }
  });

  it("uses the server clock for lifecycle times and preserves equivalent selected instants", async () => {
    const before = Date.now();
    for (const scheduledAt of [
      "2026-11-26T11:30:00.123456+03:00",
      "2026-11-26T03:30:00.123456-05:00",
    ]) {
      const created = await api("post", "/api/v1/appointments")
        .send({ appointment: { ...appointment, scheduledAt } })
        .expect(201);
      expect(created.body.scheduledAt).toBe("2026-11-26T08:30:00.123456Z");
      const createdAt = Date.parse(created.body.createdAt as string);
      expect(createdAt).toBeGreaterThanOrEqual(before);
      expect(createdAt).toBeLessThanOrEqual(Date.now());
    }
    await api("post", "/api/v1/appointments")
      .send({
        appointment: {
          ...appointment,
          createdAt: "2000-01-01T00:00:00Z",
        },
      })
      .expect(400);
  });
});
