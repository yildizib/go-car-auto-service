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
import { IntakeModule } from "../src/adapters/http/intake/module";
import { IntakeService } from "../src/application/intake/service";
import { ScopedIntake } from "../src/adapters/persistence/intake/intake.repository";
import { VisitModule } from "../src/adapters/http/visit/module";
import { VisitService } from "../src/application/visit/service";
import { ScopedVisits } from "../src/adapters/persistence/visit/scoped-visits";
import { StaffAuthService } from "../src/application/staff-auth/service";
import { StaffContextService } from "../src/application/staff-context/service";
import { DEFAULT_ROLE_GRANTS } from "../src/domain/permissions/catalog";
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
        VisitModule.register(
          new VisitService(
            new ScopedVisits(
              context,
              {
                role: "tenant",
                dataSource: tenantDb,
              },
              auth,
            ),
          ),
        ),
        IntakeModule.register(
          new IntakeService(
            new ScopedIntake(context, auth, {
              role: "tenant",
              dataSource: tenantDb,
            }),
          ),
        ),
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
  it("creates one audited visit and handover under concurrent appointment conversion", async () => {
    await f.owner.query("BEGIN");
    let customer: string, vehicle: string, otherCustomer: string;
    try {
      await f.owner.query(
        "SELECT set_config('app.actor_id',$1,true),set_config('app.tenant_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
        [f.system, f.a.id, randomUUID(), new Date().toISOString()],
      );
      [customer] = (
        await f.owner.query(
          "INSERT INTO customer(tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES($1,'person','Test','Person','123','active',now(),$2) RETURNING id",
          [f.a.id, f.system],
        )
      ).map((r: { id: string }) => r.id);
      [otherCustomer] = (
        await f.owner.query(
          "INSERT INTO customer(tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES($1,'person','Other','Person','123','active',now(),$2) RETURNING id",
          [f.a.id, f.system],
        )
      ).map((r: { id: string }) => r.id);
      [vehicle] = (
        await f.owner.query(
          "INSERT INTO vehicle(tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES($1,'ABC','ABC','active',now(),$2) RETURNING id",
          [f.a.id, f.system],
        )
      ).map((r: { id: string }) => r.id);
      await f.owner.query(
        "INSERT INTO vehicle_customer(tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES($1,$2,$3,now(),now(),$4)",
        [f.a.id, vehicle, customer, f.system],
      );
      await f.owner.query("COMMIT");
    } catch (error) {
      await f.owner.query("ROLLBACK");
      throw error;
    }
    const created = await api("post", "/api/v1/appointments")
      .send({ appointment })
      .expect(201);
    const intakePreview = `/api/v1/intake/appointments/${created.body.id}/preview`;
    const preview = await api("get", intakePreview).expect(200);
    expect(preview.body).toMatchObject({
      complaint: "Service",
      canConvert: true,
    });
    await api("get", intakePreview, readerToken).expect(200);
    const readerRole = [f.a.id, f.a.customRole, f.system];
    await f.owner.query(
      "UPDATE role_permission SET deleted_at=now(),deleted_by=$3,updated_at=now(),updated_by=$3 WHERE tenant_id=$1 AND role_id=$2 AND permission_key='appointment.read'",
      readerRole,
    );
    try {
      await api("get", intakePreview, readerToken).expect(403);
    } finally {
      await f.owner.query(
        "UPDATE role_permission SET deleted_at=NULL,deleted_by=NULL,updated_at=now(),updated_by=$3 WHERE tenant_id=$1 AND role_id=$2 AND permission_key='appointment.read'",
        readerRole,
      );
    }
    const body = {
      customerId: customer,
      vehicleId: vehicle,
      complaint: "Service",
      odometerKm: 10,
      dropOff: {
        name: "Person",
        phone: "123",
        nationalId: "private",
        email: "private@example.test",
      },
      appointmentId: created.body.id,
      appointmentVersion: created.body.version,
    };
    const walkIn = `/api/v1/intake/preview?customerId=${customer}&vehicleId=${vehicle}`;
    const [countsBefore] = await f.owner.query(
      "SELECT (SELECT count(*) FROM service_visit) AS visits,(SELECT count(*) FROM audit_event) AS audits",
    );
    await api("get", walkIn)
      .expect(200)
      .expect(({ body: result, headers }) => {
        expect(result).toEqual({
          customerId: customer,
          vehicleId: vehicle,
          customerName: "Test Person",
          plate: "ABC",
          vin: null,
          locationId: f.a.location,
        });
        expect(headers["cache-control"]).toBe("no-store");
      });
    expect(
      (
        await f.owner.query(
          "SELECT (SELECT count(*) FROM service_visit) AS visits,(SELECT count(*) FROM audit_event) AS audits",
        )
      )[0],
    ).toEqual(countsBefore);
    await request(app.getHttpServer()).get(walkIn).expect(401);
    await api("get", "/api/v1/intake/preview?customerId=0&vehicleId=1").expect(
      400,
    );
    await api("get", "/api/v1/intake/preview?customerId=1").expect(400);
    await api("get", `${walkIn}&unexpected=1`).expect(400);
    await api(
      "get",
      `/api/v1/intake/preview?customerId=${otherCustomer}&vehicleId=${vehicle}`,
    ).expect(409);
    await api(
      "get",
      `/api/v1/intake/preview?customerId=9223372036854775807&vehicleId=${vehicle}`,
    ).expect(404);
    await api("get", walkIn, tokenB, f.b.id, f.b.location).expect(404);
    await api("get", walkIn, tokenA, f.a.id, f.a.otherLocation)
      .expect(200)
      .expect(({ body: result }) =>
        expect(result.locationId).toBe(f.a.otherLocation),
      );
    await f.owner.query(
      "UPDATE customer SET status='inactive',updated_at=now(),updated_by=$2 WHERE id=$1",
      [customer, f.system],
    );
    await api("get", walkIn).expect(404);
    await f.owner.query(
      "UPDATE customer SET status='active',updated_at=now(),updated_by=$2 WHERE id=$1",
      [customer, f.system],
    );
    await f.owner.query(
      "UPDATE vehicle SET status='inactive',updated_at=now(),updated_by=$2 WHERE id=$1",
      [vehicle, f.system],
    );
    await api("get", walkIn).expect(404);
    await f.owner.query(
      "UPDATE vehicle SET status='active',updated_at=now(),updated_by=$2 WHERE id=$1",
      [vehicle, f.system],
    );
    await api("get", walkIn, readerToken, f.a.id, f.a.otherLocation).expect(
      403,
    );
    await api("get", walkIn, readerToken).expect(403);
    for (const key of ["visit.create", "customer.read", "vehicle.read"]) {
      await f.owner.query(
        "INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [f.a.id, f.a.customRole, key, f.system],
      );
    }
    await api("get", walkIn, readerToken).expect(200);
    for (const key of ["visit.create", "customer.read", "vehicle.read"]) {
      await f.owner.query(
        "UPDATE role_permission SET deleted_at=now(),deleted_by=$4,updated_at=now(),updated_by=$4 WHERE tenant_id=$1 AND role_id=$2 AND permission_key=$3",
        [f.a.id, f.a.customRole, key, f.system],
      );
      await api("get", walkIn, readerToken).expect(403);
      await f.owner.query(
        "UPDATE role_permission SET deleted_at=NULL,deleted_by=NULL,updated_at=now(),updated_by=$4 WHERE tenant_id=$1 AND role_id=$2 AND permission_key=$3",
        [f.a.id, f.a.customRole, key, f.system],
      );
    }
    await f.owner.query(
      "UPDATE role_permission SET deleted_at=now(),deleted_by=$3,updated_at=now(),updated_by=$3 WHERE tenant_id=$1 AND role_id=$2 AND permission_key IN ('visit.create','customer.read','vehicle.read')",
      [f.a.id, f.a.customRole, f.system],
    );
    const [user] = await f.owner.query(
      "SELECT app_user_id FROM actor WHERE id=$1",
      [f.a.actor],
    );
    const mismatch = jest
      .spyOn(StaffAuthService.prototype, "currentIdentity")
      .mockResolvedValue({
        userId: user.app_user_id,
        actorId: f.b.actor,
        mustChangePassword: false,
      });
    try {
      await api("post", "/api/v1/intake").send(body).expect(403);
    } finally {
      mismatch.mockRestore();
    }
    const otherPreview = await api(
      "get",
      `/api/v1/intake/appointments/${created.body.id}/preview`,
      tokenA,
      f.a.id,
      f.a.otherLocation,
    ).expect(200);
    expect(otherPreview.body.canConvert).toBe(false);
    await api("post", "/api/v1/intake", tokenA, f.a.id, f.a.otherLocation)
      .send(body)
      .expect(403);
    const direct = {
      ...body,
      appointmentId: undefined,
      appointmentVersion: undefined,
    };
    await api("post", "/api/v1/intake", tokenA, f.a.id, f.a.otherLocation)
      .send(direct)
      .expect(201)
      .expect(({ body: result }) => expect(result.appointmentId).toBeNull());
    await api("post", "/api/v1/intake")
      .send({ ...body, odometerKm: null })
      .expect(400);
    await api("post", "/api/v1/intake")
      .send({ ...body, dropOff: { name: "Person", phone: " " } })
      .expect(400);
    await api("post", "/api/v1/intake", readerToken).send(body).expect(403);
    await api("post", "/api/v1/intake")
      .send({ ...body, customerId: otherCustomer })
      .expect(409);
    await api("post", "/api/v1/intake", tokenB, f.b.id, f.b.location)
      .send(body)
      .expect(404);
    await api("post", "/api/v1/intake")
      .send({ ...body, appointmentVersion: "2" })
      .expect(409);
    expect(
      await f.owner.query(
        "SELECT id FROM service_visit WHERE appointment_id=$1",
        [created.body.id],
      ),
    ).toHaveLength(0);
    expect(
      (
        await f.owner.query("SELECT status FROM appointment WHERE id=$1", [
          created.body.id,
        ])
      )[0].status,
    ).toBe("scheduled");
    const beforeRollback = await f.owner.query(
      "SELECT id FROM audit_event WHERE subject_type='appointment' AND subject_id=$1",
      [created.body.id],
    );
    await f.owner.query(
      `CREATE FUNCTION reject_test_handover() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected handover failure'; END $$`,
    );
    await f.owner.query(
      "CREATE TRIGGER reject_test_handover BEFORE INSERT ON visit_handover FOR EACH ROW EXECUTE FUNCTION reject_test_handover()",
    );
    try {
      await api("post", "/api/v1/intake").send(body).expect(500);
      expect(
        await f.owner.query(
          "SELECT id FROM service_visit WHERE appointment_id=$1",
          [created.body.id],
        ),
      ).toHaveLength(0);
      expect(
        (
          await f.owner.query("SELECT status FROM appointment WHERE id=$1", [
            created.body.id,
          ])
        )[0].status,
      ).toBe("scheduled");
      expect(
        await f.owner.query(
          "SELECT id FROM audit_event WHERE subject_type='appointment' AND subject_id=$1",
          [created.body.id],
        ),
      ).toEqual(beforeRollback);
    } finally {
      await f.owner.query(
        "DROP TRIGGER reject_test_handover ON visit_handover",
      );
      await f.owner.query("DROP FUNCTION reject_test_handover()");
    }
    const results = await Promise.all([
      api("post", "/api/v1/intake").send(body),
      api("post", "/api/v1/intake").send(body),
    ]);
    expect(results.map((x) => x.status).sort()).toEqual([201, 409]);
    const intake = results.find((x) => x.status === 201)!;
    const visit = intake.body;
    expect(visit).toMatchObject({
      appointmentId: created.body.id,
      customerId: customer,
      vehicleId: vehicle,
      status: "open",
    });
    expect(visit).not.toHaveProperty("nationalId");
    const detail = await api("get", `/api/v1/visits/${visit.id}`).expect(200);
    expect(detail.body).toMatchObject({
      id: visit.id,
      locationId: f.a.location,
      customerName: "Test Person",
      plate: "ABC",
      handovers: [
        {
          kind: "dropoff",
          personName: "Person",
          personPhone: "123",
          createdAt: visit.createdAt,
        },
      ],
    });
    expect(detail.body.handovers[0]).not.toHaveProperty("nationalId");
    expect(detail.body.handovers[0]).not.toHaveProperty("email");
    await api(
      "get",
      `/api/v1/visits/${visit.id}`,
      tokenB,
      f.b.id,
      f.b.location,
    ).expect(404);
    await api(
      "get",
      `/api/v1/visits/${visit.id}`,
      tokenA,
      f.a.id,
      f.a.otherLocation,
    ).expect(200);
    await api(
      "patch",
      `/api/v1/visits/${visit.id}`,
      tokenA,
      f.a.id,
      f.a.otherLocation,
    )
      .send({ version: visit.version, complaint: "Changed", odometerKm: 11 })
      .expect(403);
    const updated = await api("patch", `/api/v1/visits/${visit.id}`)
      .send({ version: visit.version, complaint: "Changed", odometerKm: 11 })
      .expect(200);
    expect(updated.body).toMatchObject({
      complaint: "Changed",
      odometerKm: 11,
      version: "2",
    });
    await api("patch", `/api/v1/visits/${visit.id}`)
      .send({ version: visit.version, complaint: "Stale", odometerKm: 12 })
      .expect(409);
    await api("get", `/api/v1/visits/${visit.id}`, readerToken).expect(403);
    await api("get", "/api/v1/visits?status=invalid").expect(400);
    await api("get", "/api/v1/visits?from=2026-11-26T11:30:00").expect(400);
    await api(
      "get",
      `/api/v1/visits?from=${encodeURIComponent(visit.createdAt)}`,
    )
      .expect(200)
      .expect(({ body: list }) =>
        expect(
          list.items.some((item: { id: string }) => item.id === visit.id),
        ).toBe(true),
      );
    await api("get", `/api/v1/visits?to=${encodeURIComponent(visit.createdAt)}`)
      .expect(200)
      .expect(({ body: list }) =>
        expect(
          list.items.some((item: { id: string }) => item.id === visit.id),
        ).toBe(false),
      );
    await api("get", `/api/v1/visits?locationId=${f.a.location}&status=open`)
      .expect(200)
      .expect(({ body: list }) =>
        expect(
          list.items.some((item: { id: string }) => item.id === visit.id),
        ).toBe(true),
      );
    const [metadata] = await f.owner.query(
      `SELECT to_char(v.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created,
        to_char(a.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated,
        h.staff_user_id, actor.app_user_id, v.created_by, a.updated_by,
        h.created_by AS handover_actor, h.created_at = v.created_at AS same_time
       FROM service_visit v JOIN appointment a ON a.id=v.appointment_id
       JOIN visit_handover h ON h.visit_id=v.id
       JOIN actor ON actor.id=v.created_by WHERE v.id=$1`,
      [visit.id],
    );
    expect(visit.createdAt).toBe(metadata.created);
    expect(visit.createdAt).toBe(metadata.updated);
    expect(metadata.staff_user_id).toBe(metadata.app_user_id);
    expect(metadata.created_by).toBe(f.a.actor);
    expect(metadata.updated_by).toBe(f.a.actor);
    expect(metadata.handover_actor).toBe(f.a.actor);
    expect(metadata.same_time).toBe(true);
    const converted = await api(
      "get",
      `/api/v1/appointments/${created.body.id}`,
    ).expect(200);
    expect(converted.body.updatedAt).toBe(metadata.updated);
    await api("get", `/api/v1/intake/appointments/${created.body.id}/preview`)
      .expect(200)
      .expect(({ body: result }) => expect(result.canConvert).toBe(false));
    expect(
      await f.owner.query("SELECT id FROM visit_handover WHERE visit_id=$1", [
        visit.id,
      ]),
    ).toHaveLength(1);
    expect(
      await f.owner.query(
        `SELECT subject_type, created_by,
                to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS time
         FROM audit_event WHERE request_id=$1 ORDER BY subject_type`,
        [intake.headers["x-request-id"]],
      ),
    ).toEqual(
      ["appointment", "service_visit", "visit_handover"].map(
        (subject_type) => ({
          subject_type,
          created_by: f.a.actor,
          time: visit.createdAt,
        }),
      ),
    );
    // A custom edit grant alone must not expose the detail projection.
    await f.owner.query(
      "INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,'visit.update_open',now(),$3)",
      [f.a.id, f.a.customRole, f.system],
    );
    await api("patch", `/api/v1/visits/${visit.id}`, readerToken)
      .send({
        version: updated.body.version,
        complaint: "Denied",
        odometerKm: 12,
      })
      .expect(403);
    const edits = await Promise.all([
      api("patch", `/api/v1/visits/${visit.id}`).send({
        version: updated.body.version,
        complaint: "Concurrent edit A",
        odometerKm: 12,
      }),
      api("patch", `/api/v1/visits/${visit.id}`).send({
        version: updated.body.version,
        complaint: "Concurrent edit B",
        odometerUnavailableReason: "Display unavailable",
      }),
    ]);
    expect(edits.map((result) => result.status).sort()).toEqual([200, 409]);
    const latest = edits.find((result) => result.status === 200)!.body;
    expect(latest.version).toBe("3");
    const canceled = await api(
      "post",
      "/api/v1/intake",
      tokenA,
      f.a.id,
      f.a.otherLocation,
    )
      .send({
        customerId: customer,
        vehicleId: vehicle,
        complaint: "Direct intake",
        odometerKm: 12,
        dropOff: { name: "Person", phone: "123" },
      })
      .expect(201);
    // Seed a pending maintenance item without coupling this suite to the
    // template publication and work HTTP routes.
    await f.owner.query("BEGIN");
    try {
      await f.owner.query(
        "SELECT set_config('app.actor_id',$1,true),set_config('app.tenant_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
        [f.a.actor, f.a.id, randomUUID(), new Date().toISOString()],
      );
      await f.owner.query(
        `WITH template AS (
           INSERT INTO checklist_template(tenant_id,code,status,created_at,created_by)
           VALUES ($1,'pickup-check','active',now(),$3) RETURNING id
         ), revision AS (
           INSERT INTO template_revision(tenant_id,template_id,revision_no,title_tr,title_en,title_es,status,created_at,created_by)
           SELECT $1,id,1,'Kontrol','Check','Control','published',now(),$3 FROM template RETURNING id
         ), operation AS (
           INSERT INTO service_operation(tenant_id,visit_id,template_revision_id,kind,created_at,created_by)
           SELECT $1,$2,id,'maintenance',now(),$3 FROM revision RETURNING id
         )
         INSERT INTO operation_checklist_item(tenant_id,operation_id,sort_order,label_tr_snapshot,label_en_snapshot,label_es_snapshot,status,created_at,created_by)
         SELECT $1,id,0,'Kontrol','Check','Control','pending',now(),$3 FROM operation`,
        [f.a.id, visit.id, f.a.actor],
      );
      await f.owner.query("COMMIT");
    } catch (error) {
      await f.owner.query("ROLLBACK");
      throw error;
    }
    const closePath = `/api/v1/visits/${visit.id}/close`;
    const closure = {
      version: latest.version,
      resultSummary: " Done ",
      pickupName: " Collector ",
    };
    await request(app.getHttpServer())
      .post(closePath)
      .set("X-Tenant-Id", f.a.id)
      .set("X-Location-Id", f.a.location)
      .send(closure)
      .expect(401);
    await api("post", closePath, tokenB, f.b.id, f.b.location)
      .send(closure)
      .expect(404);
    const [operator] = await f.owner.query(
      `SELECT m.id AS membership_id, a.app_user_id AS user_id
       FROM actor a JOIN tenant_membership m ON m.user_id=a.app_user_id
       WHERE a.id=$1 AND m.tenant_id=$2`,
      [f.a.readerActor, f.a.id],
    );
    await f.owner.query(
      "INSERT INTO membership_location (tenant_id,membership_id,location_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
      [f.a.id, operator.membership_id, f.a.otherLocation, f.system],
    );
    await f.owner.query(
      `INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by)
       VALUES ($1,$2,'visit.read',now(),$3),($1,$2,'visit.cancel',now(),$3)`,
      [f.a.id, f.a.customRole, f.system],
    );
    await api("post", closePath, readerToken).send(closure).expect(403);
    await api("post", closePath, tokenA, f.a.id, f.a.otherLocation)
      .send(closure)
      .expect(403);
    const cancelPath = `/api/v1/visits/${canceled.body.id}/cancel`;
    await api("post", cancelPath, readerToken)
      .send({ version: canceled.body.version, reason: "Canceled" })
      .expect(403);
    await api("post", cancelPath, readerToken, f.a.id, f.a.otherLocation)
      .send({ version: canceled.body.version, reason: " " })
      .expect(400);
    const cancellation = await api(
      "post",
      cancelPath,
      readerToken,
      f.a.id,
      f.a.otherLocation,
    )
      .send({ version: canceled.body.version, reason: " Canceled " })
      .expect(200);
    expect(
      await f.owner.query(
        `SELECT v.updated_by, e.created_by, v.updated_at = e.created_at AS same_time,
                to_char(v.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS time
         FROM service_visit v JOIN audit_event e ON e.subject_id=v.id
         WHERE v.id=$1 AND e.request_id=$2 AND e.subject_type='service_visit'`,
        [canceled.body.id, cancellation.headers["x-request-id"]],
      ),
    ).toEqual([
      {
        updated_by: f.a.readerActor,
        created_by: f.a.readerActor,
        same_time: true,
        time: cancellation.body.updatedAt,
      },
    ]);

    const [chief] = await f.owner.query(
      `INSERT INTO tenant_role (tenant_id,name,status,created_at,created_by)
       VALUES ($1,'Chief','active',now(),$2) RETURNING id`,
      [f.a.id, f.system],
    );
    await f.owner.query(
      `INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by)
       SELECT $1,$2,key,now(),$3 FROM unnest($4::text[]) AS key`,
      [f.a.id, chief.id, f.system, DEFAULT_ROLE_GRANTS.Chief],
    );
    await f.owner.query(
      "INSERT INTO membership_role (tenant_id,membership_id,role_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
      [f.a.id, operator.membership_id, chief.id, f.system],
    );
    await api("post", closePath, readerToken).send(closure).expect(400);
    await api("post", closePath, readerToken)
      .send({
        ...closure,
        pendingItemsReason: "Reason",
        closedAt: "2026-01-01T00:00:00Z",
      })
      .expect(400);
    const attempts = await Promise.all(
      [1, 2].map(() =>
        api("post", closePath, readerToken).send({
          ...closure,
          pendingItemsReason: " Part on order ",
        }),
      ),
    );
    expect(attempts.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    const closureResponse = attempts.find(
      (response) => response.status === 200,
    )!;
    const closed = closureResponse.body;
    expect(closed.pendingItemsReason).toBe("Part on order");
    expect(closed.updatedAt).toBe(closed.closedAt);
    expect(closed.handovers[1].createdAt).toBe(closed.closedAt);
    const [pickup] = await f.owner.query(
      `SELECT h.staff_user_id, h.created_by, v.updated_by,
              h.created_at = v.closed_at AND v.updated_at = v.closed_at AS same_time
       FROM visit_handover h JOIN service_visit v ON v.id=h.visit_id
       WHERE h.visit_id=$1 AND h.kind='pickup'`,
      [visit.id],
    );
    expect(pickup).toEqual({
      staff_user_id: operator.user_id,
      created_by: f.a.readerActor,
      updated_by: f.a.readerActor,
      same_time: true,
    });
    const closureAudit = await f.owner.query(
      `SELECT subject_type, created_by,
              to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS time FROM audit_event
       WHERE visit_id=$1 AND request_id=$2 ORDER BY subject_type`,
      [visit.id, closureResponse.headers["x-request-id"]],
    );
    expect(closureAudit).toEqual(
      ["service_visit", "visit_handover"].map((subject_type) => ({
        subject_type,
        created_by: f.a.readerActor,
        time: closed.closedAt,
      })),
    );
    await expect(
      f.owner.query(
        "DELETE FROM visit_handover WHERE visit_id=$1 AND kind='pickup'",
        [visit.id],
      ),
    ).rejects.toThrow("handover records are immutable");
    await f.owner.query(
      `UPDATE membership_role SET deleted_at=now(),deleted_by=$1,updated_at=now(),updated_by=$1
       WHERE tenant_id=$2 AND membership_id=$3 AND role_id=$4`,
      [f.system, f.a.id, operator.membership_id, chief.id],
    );

    const historical = await api("get", `/api/v1/visits/${visit.id}`).expect(
      200,
    );
    expect(historical.body).toMatchObject({
      status: "closed",
      resultSummary: "Done",
      handovers: [
        { kind: "dropoff", personName: "Person" },
        {
          kind: "pickup",
          personName: "Collector",
          personPhone: null,
          createdAt: closed.closedAt,
        },
      ],
    });
    expect(historical.body.closedAt).toMatch(/\.\d{6}Z$/);
    await api("patch", `/api/v1/visits/${visit.id}`)
      .send({
        version: historical.body.version,
        complaint: "Locked",
        odometerKm: 12,
      })
      .expect(409);
    const canceledDetail = await api(
      "get",
      `/api/v1/visits/${canceled.body.id}`,
    ).expect(200);
    expect(canceledDetail.body).toMatchObject({
      status: "canceled",
      cancellationReason: "Canceled",
      closedAt: null,
      handovers: [{ kind: "dropoff" }],
    });
    await api(
      "patch",
      `/api/v1/visits/${canceled.body.id}`,
      tokenA,
      f.a.id,
      f.a.otherLocation,
    )
      .send({
        version: canceledDetail.body.version,
        complaint: "Locked",
        odometerKm: 12,
      })
      .expect(409);
    for (const [status, id] of [
      ["closed", visit.id],
      ["canceled", canceled.body.id],
    ]) {
      const list = await api("get", `/api/v1/visits?status=${status}`).expect(
        200,
      );
      expect(list.body.items).toEqual(
        expect.arrayContaining([expect.objectContaining({ id, status })]),
      );
    }
  });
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
    async function expectAppointmentAudit(
      requestId: string,
      time: string,
      field: "created" | "updated",
    ) {
      expect(time).toMatch(/\.\d{6}Z$/);
      expect(
        await f.owner.query(
          `SELECT a.${field}_by AS row_actor, e.created_by AS audit_actor,
                  a.${field}_at = e.created_at AS same_time,
                  to_char(a.${field}_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS time
           FROM appointment a JOIN audit_event e ON e.subject_id=a.id AND e.tenant_id=a.tenant_id
           WHERE a.id=$1 AND e.subject_type='appointment' AND e.request_id=$2`,
          [id, requestId],
        ),
      ).toEqual([
        {
          row_actor: f.a.actor,
          audit_actor: f.a.actor,
          same_time: true,
          time,
        },
      ]);
    }
    await expectAppointmentAudit(
      created.headers["x-request-id"],
      created.body.createdAt,
      "created",
    );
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
    await expectAppointmentAudit(
      changed.headers["x-request-id"],
      changed.body.updatedAt,
      "updated",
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
    await expectAppointmentAudit(
      canceled.headers["x-request-id"],
      canceled.body.updatedAt,
      "updated",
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
    await api("post", `/api/v1/appointments/${id}/delete`)
      .send({ version: "2" })
      .expect(409);
    expect(await snapshot()).toEqual(before);
  });
  it("restores only eligible deleted appointments at the selected location and audits each mutation once", async () => {
    const appointments = "/api/v1/appointments";
    const trash = "/api/v1/trash/appointments";
    const { owner } = f;
    const [linkedCustomer] = await owner.query(
      `INSERT INTO customer (tenant_id,kind,first_name,last_name,phone,status,created_at,created_by)
       VALUES ($1,'person','Alex','Trash','123','active',now(),$2) RETURNING id`,
      [f.a.id, f.system],
    );
    const [linkedVehicle] = await owner.query(
      `INSERT INTO vehicle (tenant_id,plate,normalized_plate,status,created_at,created_by)
       VALUES ($1,'APPT-TRASH','APPT-TRASH','inactive',now(),$2) RETURNING id`,
      [f.a.id, f.system],
    );
    const { body: original } = await api("post", appointments)
      .send({
        appointment: {
          ...appointment,
          customerId: linkedCustomer.id,
          vehicleId: linkedVehicle.id,
        },
      })
      .expect(201);
    const normal = `${appointments}/${original.id}`;
    const remove = `${normal}/delete`;
    const detail = `${trash}/${original.id}`;
    const restore = `${detail}/restore`;
    const grant = (key: string) =>
      owner.query(
        "INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [f.a.id, f.a.customRole, key, f.system],
      );
    const anonymous = request(app.getHttpServer());
    await anonymous.get(trash).expect(401);
    await anonymous.get(detail).expect(401);
    await anonymous.post(remove).send({ version: "1" }).expect(401);
    await anonymous.post(restore).send({ version: "2" }).expect(401);
    await api("post", remove, readerToken).send({ version: "1" }).expect(403);
    await grant("trash.read");
    await api("get", trash, readerToken).expect(403);
    await grant("appointment.delete");
    await api("get", detail).expect(404);
    await api("post", remove).send({ version: 1 }).expect(400);
    await api("post", remove).send({ version: "2" }).expect(409);
    await api("post", remove, tokenB, f.b.id, f.b.location)
      .send({ version: "1" })
      .expect(404);
    const wrongLocation = await api(
      "post",
      remove,
      tokenA,
      f.a.id,
      f.a.otherLocation,
    ).send({ version: "1" });
    expect([403, 404]).toContain(wrongLocation.status);

    const deleted = await api("post", remove, readerToken)
      .send({ version: "1" })
      .expect(200, { id: original.id, version: "2" });
    await api("get", normal).expect(404);
    await api(
      "get",
      `/api/v1/intake/appointments/${original.id}/preview`,
    ).expect(404);
    const entry = await api("get", detail, readerToken).expect(200);
    expect(entry.body).toMatchObject({
      id: original.id,
      locationId: f.a.location,
      status: "scheduled",
      version: "2",
      scheduledAt: "2026-11-26T08:30:00.123456Z",
      deletedAt: expect.stringMatching(/Z$/),
      deletedBy: f.a.readerActor,
    });
    await api("get", `${trash}?limit=1`, readerToken).expect(200, {
      items: [entry.body],
    });
    await api("get", `${trash}?limit=1&offset=1`).expect(200, { items: [] });
    await api("get", `${trash}?limit=0`).expect(400);
    await api("get", `${trash}/01`).expect(400);
    await api("get", trash, tokenA, f.a.id, f.a.otherLocation).expect(200, {
      items: [],
    });
    await api("get", detail, tokenA, f.a.id, f.a.otherLocation).expect(404);
    await api("get", trash, tokenB, f.b.id, f.b.location).expect(200, {
      items: [],
    });
    await api("get", detail, tokenB, f.b.id, f.b.location).expect(404);
    await api("post", restore, readerToken).send({ version: "2" }).expect(403);
    await grant("trash.restore");
    await api("post", restore, tokenA, f.a.id, f.a.otherLocation)
      .send({ version: "2" })
      .expect(404);
    await api("post", restore, tokenB, f.b.id, f.b.location)
      .send({ version: "2" })
      .expect(404);
    await api("post", restore, readerToken).send({ version: 2 }).expect(400);
    await api("post", restore, readerToken).send({ version: "1" }).expect(409);
    for (const [table, id, message] of [
      ["customer", linkedCustomer.id, "Customer not found"],
      ["vehicle", linkedVehicle.id, "Vehicle not found"],
    ] as const) {
      await owner.query(
        `UPDATE ${table} SET deleted_at=now(),deleted_by=$1,updated_at=now(),updated_by=$1 WHERE id=$2`,
        [f.system, id],
      );
      const denied = await api("post", restore, readerToken)
        .send({ version: "2" })
        .expect(409);
      expect(denied.body.message).toBe(message);
      await api("get", detail).expect(200, entry.body);
      await owner.query(
        `UPDATE ${table} SET deleted_at=NULL,deleted_by=NULL,updated_at=now(),updated_by=$1 WHERE id=$2`,
        [f.system, id],
      );
    }
    const responses = await Promise.all(
      [1, 2].map(() =>
        api("post", restore, readerToken).send({ version: "2" }),
      ),
    );
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    const restored = responses.find(({ status }) => status === 200)!;
    expect(restored.body).toEqual({ id: original.id, version: "3" });
    await api("get", detail).expect(404);
    const current = await api("get", normal).expect(200);
    expect(current.body).toEqual({
      ...original,
      version: "3",
      updatedBy: f.a.readerActor,
      updatedAt: expect.stringMatching(/Z$/),
    });
    const events = await owner.query(
      `SELECT action, created_by, location_id, request_id, before_data, after_data FROM audit_event
       WHERE tenant_id=$1 AND subject_type='appointment' AND subject_id=$2 AND action IN ('delete','restore') ORDER BY id`,
      [f.a.id, original.id],
    );
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      action: "delete",
      created_by: f.a.readerActor,
      location_id: f.a.location,
      request_id: deleted.headers["x-request-id"],
      before_data: { deleted_at: null },
      after_data: { deleted_at: expect.any(String) },
    });
    expect(events[1]).toMatchObject({
      action: "restore",
      created_by: f.a.readerActor,
      location_id: f.a.location,
      request_id: restored.headers["x-request-id"],
      before_data: { deleted_at: expect.any(String) },
      after_data: { deleted_at: null, deleted_by: null },
    });
    await api("post", `${normal}/cancel`).send({ version: "3" }).expect(201);
    await api("post", remove).send({ version: "4" }).expect(409);
    await api("get", detail).expect(404);
    const { body: spec } = await anonymous
      .get("/api/v1/openapi.json")
      .expect(200);
    expect(
      spec.paths[`${appointments}/{id}/delete`].post.responses["200"],
    ).toBeDefined();
    expect(spec.paths[trash].get.responses["200"].content).toBeDefined();
    expect(spec.paths[`${trash}/{id}`].get.responses["404"]).toBeDefined();
    expect(
      spec.paths[`${trash}/{id}/restore`].post.responses["409"],
    ).toBeDefined();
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
    expect(spec.body.paths["/api/v1/intake"].post).toBeDefined();
    for (const [action, dto, required] of [
      ["close", "CloseVisitDto", ["version", "resultSummary", "pickupName"]],
      ["cancel", "CancelVisitDto", ["version", "reason"]],
    ] as const) {
      const operation = spec.body.paths[`/api/v1/visits/{id}/${action}`].post;
      expect(
        operation.requestBody.content["application/json"].schema.$ref,
      ).toBe(`#/components/schemas/${dto}`);
      expect(
        operation.responses["200"].content["application/json"].schema.$ref,
      ).toBe("#/components/schemas/VisitDetail");
      expect(operation.responses["409"]).toBeDefined();
      expect(spec.body.components.schemas[dto].required).toEqual(
        expect.arrayContaining([...required]),
      );
    }
    const walkInSpec = spec.body.paths["/api/v1/intake/preview"].get;
    expect(walkInSpec.parameters.map((p: { name: string }) => p.name)).toEqual(
      expect.arrayContaining(["customerId", "vehicleId"]),
    );
    expect(
      spec.body.paths["/api/v1/intake/appointments/{id}/preview"].get,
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
  it("keeps appointment lifecycle timestamps in server UTC with a skewed client clock", async () => {
    const [before] = await f.owner.query("SELECT clock_timestamp() AS time");
    const created = await api("post", "/api/v1/appointments")
      .set("Date", new Date("2000-01-01T00:00:00Z").toUTCString())
      .send({ appointment })
      .expect(201);
    const path = `/api/v1/appointments/${created.body.id}`;
    const updated = await api("patch", path)
      .set("Date", new Date("2090-01-01T00:00:00Z").toUTCString())
      .send({
        version: created.body.version,
        appointment: { ...appointment, reason: "Clock regression" },
      })
      .expect(200);
    const [stored] = await f.owner.query(
      `SELECT clock_timestamp() AS time,
              to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",
              to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updatedAt"
         FROM appointment WHERE id=$1`,
      [created.body.id],
    );
    expect(created.body.createdAt).toMatch(/\.\d{6}Z$/);
    expect(updated.body.updatedAt).toMatch(/\.\d{6}Z$/);
    expect(created.body.createdAt).toBe(stored.createdAt);
    expect(updated.body.createdAt).toBe(stored.createdAt);
    expect(updated.body.updatedAt).toBe(stored.updatedAt);
    expect(Date.parse(stored.createdAt)).toBeGreaterThanOrEqual(
      before.time.getTime(),
    );
    expect(Date.parse(stored.updatedAt)).toBeGreaterThanOrEqual(
      Date.parse(stored.createdAt),
    );
    expect(Date.parse(stored.updatedAt)).toBeLessThanOrEqual(
      stored.time.getTime(),
    );
  });

  async function createIntakeVisit(plate: string) {
    const [reference] = await f.owner.manager.transaction(async (manager) => {
      await manager.query(
        "SELECT set_config('app.actor_id',$1,true),set_config('app.tenant_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
        [f.system, f.a.id, randomUUID(), new Date().toISOString()],
      );
      return manager.query(
        `WITH customer AS (
           INSERT INTO customer(tenant_id,kind,first_name,last_name,phone,status,created_at,created_by)
           VALUES ($1,'person','Linked','Visit','123','active',now(),$2) RETURNING id
         ), vehicle AS (
           INSERT INTO vehicle(tenant_id,plate,normalized_plate,status,created_at,created_by)
           VALUES ($1,$3,$3,'active',now(),$2) RETURNING id
         )
         INSERT INTO vehicle_customer(tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by)
         SELECT $1,vehicle.id,customer.id,now(),now(),$2 FROM vehicle,customer
         RETURNING customer_id, vehicle_id`,
        [f.a.id, f.system, plate],
      );
    });
    return (
      await api("post", "/api/v1/intake")
        .send({
          customerId: reference.customer_id,
          vehicleId: reference.vehicle_id,
          complaint: "Source intake",
          odometerKm: 10,
          dropOff: { name: "Driver", phone: "123" },
        })
        .expect(201)
    ).body;
  }

  it("confirms capture provenance once and requires the same intake value and source image", async () => {
    const target = await createIntakeVisit("AB-123-CD");
    const unrelated = await createIntakeVisit("GE204OTHER");
    const path = `/api/v1/intake/${target.id}/captures`;
    const rows = () =>
      f.owner.query("SELECT id FROM intake_capture WHERE visit_id=$1", [
        target.id,
      ]);
    const image = (visitId: string) =>
      f.owner.manager.transaction(async (manager) => {
        await manager.query(
          "SELECT set_config('app.actor_id',$1,true),set_config('app.tenant_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
          [f.system, f.a.id, randomUUID(), new Date().toISOString()],
        );
        const [asset] = await manager.query(
          `INSERT INTO media_asset (tenant_id,storage_key,mime_type,size_bytes,sha256,status,created_at,created_by)
         VALUES ($1,$2,'image/png',1,$3,'active',now(),$4) RETURNING id`,
          [f.a.id, randomUUID(), "a".repeat(64), f.system],
        );
        await manager.query(
          `INSERT INTO visit_media (tenant_id,visit_id,asset_id,purpose,created_at,created_by)
         VALUES ($1,$2,$3,'intake',now(),$4)`,
          [f.a.id, visitId, asset.id, f.system],
        );
        return asset.id as string;
      });
    const assetId = await image(target.id);
    const wrongAssetId = await image(unrelated.id);
    expect(await rows()).toEqual([]);
    const plate = {
      fieldName: "plate",
      decision: "corrected",
      ocrCandidate: "AB-183-CD",
      confirmedValue: "AB-123-CD",
      assetId,
    };
    await request(app.getHttpServer()).post(path).send(plate).expect(401);
    await api("post", path, tokenB, f.b.id, f.b.location)
      .send(plate)
      .expect(404);
    await api("post", path, tokenA, f.a.id, f.a.otherLocation)
      .send(plate)
      .expect(404);
    await api("post", path)
      .send({ ...plate, assetId: wrongAssetId })
      .expect(404);
    await api("post", path)
      .send({ ...plate, confirmedValue: "XY-123-CD" })
      .expect(409);
    await api("post", path)
      .send({
        fieldName: "odometer",
        decision: "manual",
        confirmedValue: "-1",
      })
      .expect(400);
    await api("post", path)
      .send({
        fieldName: "vin",
        decision: "manual",
        confirmedValue: "1M8GDM9AXKP042788",
      })
      .expect(409);
    expect(await rows()).toEqual([]);
    const accepted = await Promise.all(
      [1, 2].map(() => api("post", path).send(plate).expect(200)),
    );
    expect(accepted[1].body).toEqual(accepted[0].body);
    expect(accepted[0].body).toMatchObject({
      ...plate,
      visitId: target.id,
      createdBy: f.a.actor,
      createdAt: expect.stringMatching(/Z$/),
    });
    expect(await rows()).toEqual([{ id: accepted[0].body.id }]);
    await api("post", path)
      .send({ ...plate, ocrCandidate: "AB-143-CD" })
      .expect(409);
    const odometer = await api("post", path)
      .send({
        fieldName: "odometer",
        decision: "manual",
        confirmedValue: "10",
      })
      .expect(200);
    expect(odometer.body).toMatchObject({
      assetId: null,
      ocrCandidate: null,
      confirmedValue: "10",
    });
    const events = await f.owner.query(
      `SELECT action, subject_id, created_by FROM audit_event
       WHERE visit_id=$1 AND subject_type='intake_capture' ORDER BY id`,
      [target.id],
    );
    expect(events).toEqual(
      [accepted[0], odometer].map(({ body }) => ({
        action: "intake.capture.confirm",
        subject_id: body.id,
        created_by: f.a.actor,
      })),
    );
    const spec = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    expect(
      spec.body.paths["/api/v1/intake/{visitId}/captures"].post.responses[
        "409"
      ],
    ).toBeDefined();
  });

  it("authorizes both transfer locations, rolls back a failed destination, and commits only one successor", async () => {
    const source = await createIntakeVisit("GE209");
    const path = `/api/v1/visits/${source.id}/transfer`;
    const payload = {
      version: source.version,
      destinationLocationId: f.a.otherLocation,
      reason: "  Specialist workshop  ",
      resultSummary: "Initial inspection complete",
      pickupName: "Driver",
      intake: {
        complaint: "Continue diagnostics",
        odometerKm: 11,
        dropOffName: "Driver",
        dropOffPhone: "321",
      },
    };
    await request(app.getHttpServer()).post(path).send(payload).expect(401);
    await api("post", path, tokenB, f.b.id, f.b.location)
      .send({ ...payload, destinationLocationId: f.b.otherLocation })
      .expect(404);
    await api("post", path, tokenA, f.a.id, f.a.otherLocation)
      .send({ ...payload, destinationLocationId: f.a.location })
      .expect(403);
    await api("post", path)
      .send({ ...payload, destinationLocationId: f.a.location })
      .expect(400);
    await api("post", path)
      .send({ ...payload, destinationLocationId: f.b.location })
      .expect(403);
    await api("post", path)
      .send({ ...payload, intake: { ...payload.intake, dropOffPhone: " " } })
      .expect(400);
    await api("post", path)
      .send({ ...payload, pickupName: " " })
      .expect(400);
    await api("post", path)
      .send({ ...payload, intake: { ...payload.intake, createdBy: f.a.actor } })
      .expect(400);
    // The lifecycle test grants this reader Chief; restore the custom-only
    // grants so a denied transfer can exercise each permission independently.
    const [reader] = await f.owner.query(
      `SELECT m.id FROM tenant_membership m
       JOIN actor a ON a.app_user_id=m.user_id
       WHERE m.tenant_id=$1 AND a.id=$2`,
      [f.a.id, f.a.readerActor],
    );
    await f.owner.query(
      `UPDATE membership_role SET deleted_at=now(),deleted_by=$4,updated_at=now(),updated_by=$4
       WHERE tenant_id=$1 AND membership_id=$2 AND role_id<>$3 AND deleted_at IS NULL`,
      [f.a.id, reader.id, f.a.customRole, f.system],
    );
    await f.owner.query(
      `INSERT INTO membership_location (tenant_id,membership_id,location_id,created_at,created_by)
       VALUES ($1,$2,$3,now(),$4) ON CONFLICT DO NOTHING`,
      [f.a.id, reader.id, f.a.otherLocation, f.system],
    );
    await f.owner.query(
      `INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by)
       VALUES ($1,$2,'visit.read',now(),$3) ON CONFLICT DO NOTHING`,
      [f.a.id, f.a.customRole, f.system],
    );
    await api("post", path, readerToken).send(payload).expect(403);
    await f.owner.query(
      `INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by)
       VALUES ($1,$2,'visit.close',now(),$3)`,
      [f.a.id, f.a.customRole, f.system],
    );
    // This caller can close at the source and is assigned to the destination,
    // but the custom grant does not allow opening the successor.
    await api("post", path, readerToken).send(payload).expect(403);
    const [unassigned] = await f.owner.query(
      `INSERT INTO location(tenant_id,name,status,created_at,created_by)
       VALUES ($1,'Unassigned transfer location','active',now(),$2) RETURNING id`,
      [f.a.id, f.system],
    );
    await api("post", path)
      .send({ ...payload, destinationLocationId: unassigned.id })
      .expect(403);
    const destinationStatus = (status: "active" | "inactive") =>
      f.owner.query(
        "UPDATE location SET status=$1,updated_at=now(),updated_by=$2 WHERE id=$3",
        [status, f.system, f.a.otherLocation],
      );
    await destinationStatus("inactive");
    try {
      await api("post", path).send(payload).expect(403);
    } finally {
      await destinationStatus("active");
    }

    await f.owner.query(`
      CREATE FUNCTION reject_transfer_dropoff() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.kind='dropoff' THEN RAISE EXCEPTION 'injected destination failure'; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER reject_transfer_dropoff BEFORE INSERT ON visit_handover
      FOR EACH ROW EXECUTE FUNCTION reject_transfer_dropoff();
    `);
    let failedRequest: string;
    try {
      const failed = await api("post", path).send(payload).expect(500);
      failedRequest = failed.headers["x-request-id"];
    } finally {
      await f.owner.query(
        "DROP TRIGGER reject_transfer_dropoff ON visit_handover; DROP FUNCTION reject_transfer_dropoff()",
      );
    }
    expect(
      (await api("get", `/api/v1/visits/${source.id}`).expect(200)).body,
    ).toMatchObject({
      status: "open",
      version: source.version,
      closedAt: null,
      handovers: [{ kind: "dropoff" }],
    });
    expect(
      await f.owner.query(
        "SELECT id FROM service_visit WHERE previous_visit_id=$1",
        [source.id],
      ),
    ).toEqual([]);
    expect(
      await f.owner.query("SELECT id FROM audit_event WHERE request_id=$1", [
        failedRequest,
      ]),
    ).toEqual([]);

    const outcomes = await Promise.all([
      api("post", path).send(payload),
      api("post", path).send(payload),
    ]);
    expect(outcomes.map(({ status }) => status).sort()).toEqual([200, 409]);
    const success = outcomes.find(({ status }) => status === 200)!;
    expect(success.headers["cache-control"]).toBe("no-store");
    const { source: closed, destination } = success.body;
    expect(closed).toMatchObject({
      id: source.id,
      locationId: f.a.location,
      status: "closed",
      version: "2",
      nextVisitIds: [destination.id],
      updatedAt: closed.closedAt,
      handovers: [
        { kind: "dropoff" },
        { kind: "pickup", personName: "Driver", createdAt: closed.closedAt },
      ],
    });
    expect(closed.closedAt).not.toBeNull();
    expect(destination).toMatchObject({
      previousVisitId: source.id,
      locationId: f.a.otherLocation,
      status: "open",
      customerId: source.customerId,
      vehicleId: source.vehicleId,
      transferReason: "Specialist workshop",
      nextVisitIds: [],
      createdAt: closed.closedAt,
      handovers: [
        {
          kind: "dropoff",
          personName: "Driver",
          personPhone: "321",
          createdAt: closed.closedAt,
        },
      ],
    });
    expect(
      await f.owner.query(
        "SELECT id FROM service_visit WHERE previous_visit_id=$1",
        [source.id],
      ),
    ).toEqual([{ id: destination.id }]);
    const audit = await f.owner.query(
      `SELECT e.visit_id, e.location_id, e.action, e.reason, e.created_by,
              to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS time,
              CASE
                WHEN e.subject_type='visit_handover' THEN
                  h.created_by=e.created_by AND h.created_at=e.created_at AND h.staff_user_id=a.app_user_id
                WHEN e.visit_id=$2 THEN
                  v.updated_by=e.created_by AND v.updated_at=e.created_at AND v.closed_at=e.created_at
                ELSE v.created_by=e.created_by AND v.created_at=e.created_at
              END AS row_matches
       FROM audit_event e
       JOIN service_visit v ON v.id=e.visit_id
       JOIN actor a ON a.id=e.created_by
       LEFT JOIN visit_handover h ON e.subject_type='visit_handover' AND h.id=e.subject_id AND h.visit_id=v.id
       WHERE e.request_id=$1`,
      [success.headers["x-request-id"], source.id],
    );
    const event = {
      action: "visit.transfer",
      reason: "Specialist workshop",
      created_by: f.a.actor,
      time: closed.closedAt,
      row_matches: true,
    };
    expect(audit).toHaveLength(4);
    expect(
      audit.filter((row: { visit_id: string }) => row.visit_id === source.id),
    ).toEqual([
      { ...event, visit_id: source.id, location_id: f.a.location },
      { ...event, visit_id: source.id, location_id: f.a.location },
    ]);
    expect(
      audit.filter(
        (row: { visit_id: string }) => row.visit_id === destination.id,
      ),
    ).toEqual([
      { ...event, visit_id: destination.id, location_id: f.a.otherLocation },
      { ...event, visit_id: destination.id, location_id: f.a.otherLocation },
    ]);
    await api("post", path)
      .send({ ...payload, version: closed.version })
      .expect(409);
    expect(
      (await api("get", `/api/v1/visits/${source.id}`).expect(200)).body,
    ).toMatchObject({
      closedAt: closed.closedAt,
      nextVisitIds: [destination.id],
      locationName: expect.any(String),
    });
    expect(
      (await api("get", `/api/v1/visits/${destination.id}`).expect(200)).body,
    ).toMatchObject({
      previousVisitId: source.id,
      locationId: f.a.otherLocation,
      locationName: expect.any(String),
    });
    const { body: spec } = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    expect(
      spec.paths["/api/v1/visits/{id}/transfer"].post.responses["200"].content[
        "application/json"
      ].schema.$ref,
    ).toBe("#/components/schemas/VisitTransferResult");
  });

  it("previews a versioned closed result without changing the visit or audit history", async () => {
    const visit = await createIntakeVisit("GE211PREVIEW");
    const path = `/api/v1/visits/${visit.id}`;
    const previewPath = `${path}/amend/preview`;
    const proposal = { resultSummary: "  Bearing replaced  " };
    await api("post", previewPath)
      .send({ ...proposal, version: visit.version })
      .expect(409);
    const { body: closed } = await api("post", `${path}/close`)
      .send({
        version: visit.version,
        resultSummary: "Bearing inspected",
        pickupName: "Driver",
      })
      .expect(200);
    const payload = { ...proposal, version: closed.version };
    const visitAudit = () =>
      f.owner.query(
        "SELECT id FROM audit_event WHERE visit_id=$1 ORDER BY id",
        [visit.id],
      );
    const before = await visitAudit();
    expect(before.length).toBeGreaterThan(0);

    await f.owner.query(
      `INSERT INTO role_permission(tenant_id,role_id,permission_key,created_at,created_by)
       VALUES ($1,$2,'visit.read',now(),$3) ON CONFLICT DO NOTHING`,
      [f.a.id, f.a.customRole, f.system],
    );
    await api("get", path, readerToken).expect(200);
    await api("post", previewPath, readerToken).send(payload).expect(403);
    await api("post", previewPath, tokenA, f.a.id, f.a.otherLocation)
      .send(payload)
      .expect(403);
    await api("post", previewPath, tokenB, f.b.id, f.b.location)
      .send(payload)
      .expect(404);
    await request(app.getHttpServer())
      .post(previewPath)
      .send(payload)
      .expect(401);
    await api("post", previewPath)
      .send({ ...payload, version: visit.version })
      .expect(409);
    await api("post", previewPath).send(proposal).expect(400);
    await api("post", previewPath)
      .send({ ...payload, resultSummary: " " })
      .expect(400);
    await api("post", previewPath)
      .send({ ...payload, resultSummary: closed.resultSummary })
      .expect(400);

    const previews = await Promise.all([
      api("post", previewPath).send(payload).expect(200),
      api("post", previewPath).send(payload).expect(200),
    ]);
    for (const preview of previews) {
      expect(preview.headers["cache-control"]).toBe("no-store");
      expect(preview.body).toEqual({
        id: visit.id,
        version: closed.version,
        currentResultSummary: "Bearing inspected",
        proposedResultSummary: "Bearing replaced",
      });
      const requestId = preview.headers["x-request-id"];
      expect(requestId).toEqual(expect.any(String));
      expect(
        await f.owner.query("SELECT id FROM audit_event WHERE request_id=$1", [
          requestId,
        ]),
      ).toEqual([]);
    }
    expect((await api("get", path).expect(200)).body).toEqual(closed);
    expect(await visitAudit()).toEqual(before);

    const { body: spec } = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    const operation = spec.paths["/api/v1/visits/{id}/amend/preview"].post;
    expect(operation.requestBody.content["application/json"].schema.$ref).toBe(
      "#/components/schemas/AmendClosedVisitPreviewDto",
    );
    expect(
      operation.responses["200"].content["application/json"].schema.$ref,
    ).toBe("#/components/schemas/VisitAmendmentPreviewResult");
  });

  it("amends a closed result once, keeping closure and recording the complete audit event", async () => {
    const visit = await createIntakeVisit("GE211");
    const path = `/api/v1/visits/${visit.id}`;
    const amendment = {
      reason: "  Correct inspection result  ",
      resultSummary: "  Bearing inspected and replaced  ",
    };
    await api("post", `${path}/amend`)
      .send({ ...amendment, version: visit.version })
      .expect(409);
    const { body: closed } = await api("post", `${path}/close`)
      .send({
        version: visit.version,
        resultSummary: "Bearing inspected",
        pickupName: "Driver",
      })
      .expect(200);
    const payload = { ...amendment, version: closed.version };

    await f.owner.query(
      `INSERT INTO role_permission(tenant_id,role_id,permission_key,created_at,created_by)
       VALUES ($1,$2,'visit.read',now(),$3) ON CONFLICT DO NOTHING`,
      [f.a.id, f.a.customRole, f.system],
    );
    await api("get", path, readerToken).expect(200);
    await api("post", `${path}/amend`, readerToken).send(payload).expect(403);
    await api("post", `${path}/amend`, tokenA, f.a.id, f.a.otherLocation)
      .send(payload)
      .expect(403);
    await api("post", `${path}/amend`, tokenB, f.b.id, f.b.location)
      .send(payload)
      .expect(404);
    await request(app.getHttpServer())
      .post(`${path}/amend`)
      .send(payload)
      .expect(401);
    await api("post", `${path}/amend`)
      .send({ version: closed.version, resultSummary: amendment.resultSummary })
      .expect(400);
    await api("post", `${path}/amend`)
      .send({ ...payload, reason: " " })
      .expect(400);
    await api("post", `${path}/amend`)
      .send({ ...payload, closedAt: "2026-01-01T00:00:00Z" })
      .expect(400);
    await api("post", `${path}/amend`)
      .send({ ...payload, resultSummary: closed.resultSummary })
      .expect(400);
    await api("patch", path)
      .send({
        version: closed.version,
        complaint: "Ordinary edit",
        odometerKm: 10,
      })
      .expect(409);
    await api("post", `${path}/amend`)
      .send({ ...payload, version: visit.version })
      .expect(409);
    expect((await api("get", path).expect(200)).body).toEqual(closed);

    await f.owner.query(`
      CREATE FUNCTION reject_visit_amendment_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'injected amendment audit failure'; END $$;
      CREATE TRIGGER reject_visit_amendment_audit BEFORE INSERT ON audit_event
      FOR EACH ROW WHEN (NEW.action = 'visit.amend_closed')
      EXECUTE FUNCTION reject_visit_amendment_audit();
    `);
    try {
      await api("post", `${path}/amend`).send(payload).expect(500);
    } finally {
      await f.owner.query(`
        DROP TRIGGER reject_visit_amendment_audit ON audit_event;
        DROP FUNCTION reject_visit_amendment_audit();
      `);
    }
    expect((await api("get", path).expect(200)).body).toEqual(closed);

    const amended = await api("post", `${path}/amend`)
      .send(payload)
      .expect(200);
    expect(amended.headers["cache-control"]).toBe("no-store");
    expect(amended.body).toMatchObject({
      id: visit.id,
      locationId: closed.locationId,
      status: "closed",
      closedAt: closed.closedAt,
      version: (BigInt(closed.version) + 1n).toString(),
      resultSummary: "Bearing inspected and replaced",
      handovers: closed.handovers,
    });
    await api("post", `${path}/amend`).send(payload).expect(409);
    const requestId = amended.headers["x-request-id"];
    expect(requestId).toEqual(expect.any(String));
    const events = await f.owner.query(
      `SELECT e.subject_type, e.subject_id, e.location_id, e.created_by, e.request_id,
              e.reason, e.before_data, e.after_data, v.updated_by,
              v.updated_at=e.created_at AS same_time,
              to_char(v.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS time
       FROM audit_event e JOIN service_visit v ON v.id=e.visit_id
       WHERE e.visit_id=$1 AND e.action='visit.amend_closed'`,
      [visit.id],
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      subject_type: "service_visit",
      subject_id: visit.id,
      location_id: f.a.location,
      created_by: f.a.actor,
      updated_by: f.a.actor,
      same_time: true,
      time: amended.body.updatedAt,
      request_id: requestId,
      reason: "Correct inspection result",
      before_data: { status: "closed", result_summary: "Bearing inspected" },
      after_data: {
        status: "closed",
        result_summary: "Bearing inspected and replaced",
      },
    });
    expect(events[0].after_data.closed_at).toBe(
      events[0].before_data.closed_at,
    );
    const { body: spec } = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    expect(
      spec.paths["/api/v1/visits/{id}/amend"].post.requestBody.content[
        "application/json"
      ].schema.$ref,
    ).toBe("#/components/schemas/AmendClosedVisitDto");
  });
});
