import "reflect-metadata";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { DataSource } from "typeorm";
import request from "supertest";
import { configureApp } from "../src/app";
import { VehicleService } from "../src/application/vehicle/service";
import { ScopedVehicles } from "../src/adapters/persistence/vehicle/scoped-vehicles";
import { VehicleModule } from "../src/adapters/http/vehicle/module";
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

describe("vehicle API on PostgreSQL", () => {
  jest.setTimeout(60000);
  let f: TwoTenantFixture,
    staffDb: DataSource,
    tenantDb: DataSource,
    app: INestApplication;
  let auth: StaffAuthService,
    tokenA: string,
    tokenB: string,
    readerToken: string;
  const role = `vehicle_staff_${randomBytes(8).toString("hex")}`;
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
    auth = new StaffAuthService(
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
    for (const key of ["vehicle.read", "vehicle.create", "vehicle.update_open"])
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
        VehicleModule.register(
          new VehicleService(
            new ScopedVehicles(context, {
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
  async function customer(name: string) {
    const rows = await f.owner.query(
      "INSERT INTO customer (tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person',$2,'Test','123','active',now(),$3) RETURNING id",
      [f.a.id, name, f.system],
    );
    return rows[0].id as string;
  }
  const vehicle = { plate: "GB / 12-ABC", status: "active" };
  async function create(customerId: string, values: object = {}) {
    return api("post", "/api/v1/vehicles")
      .send({
        customerId,
        vehicle: { ...vehicle, ...values },
      })
      .expect(201);
  }
  it("creates duplicate foreign plates without VIN and reads across locations, not tenants", async () => {
    const customerId = await customer("First");
    const first = await create(customerId);
    const second = await create(customerId);
    expect(first.body.id).not.toBe(second.body.id);
    expect(first.body.vin).toBeNull();
    const list = await api(
      "get",
      "/api/v1/vehicles?search=GB",
      tokenA,
      f.a.id,
      f.a.otherLocation,
    ).expect(200);
    expect(list.body.items.map((x: { id: string }) => x.id)).toEqual(
      expect.arrayContaining([first.body.id, second.body.id]),
    );
    const detail = await api(
      "get",
      `/api/v1/vehicles/${first.body.id}`,
      tokenA,
      f.a.id,
      f.a.otherLocation,
    ).expect(200);
    expect(detail.body.delivered).toBe(false);
    expect(detail.body.associations).toEqual([
      expect.objectContaining({ customerId, validTo: null }),
    ]);
    const [history] = await f.owner.query(
      `SELECT to_char(valid_from AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS instant FROM vehicle_customer WHERE vehicle_id=$1`,
      [first.body.id],
    );
    expect(detail.body.associations[0].validFrom).toBe(history.instant);
    await api(
      "get",
      `/api/v1/vehicles/${first.body.id}`,
      tokenB,
      f.b.id,
      f.b.location,
    ).expect(404);
    await api("get", "/api/v1/vehicles", tokenA, f.a.id, f.b.location).expect(
      403,
    );
    const rows = await f.owner.query(
      "SELECT created_by,request_id FROM audit_event WHERE tenant_id=$1 AND subject_type='vehicle' AND subject_id=$2",
      [f.a.id, first.body.id],
    );
    expect(rows).toEqual([
      expect.objectContaining({
        created_by: f.a.actor,
        request_id: first.headers["x-request-id"],
      }),
    ]);
  });
  it("rejects VIN conflicts and rolls back both vehicle and link", async () => {
    const customerId = await customer("Vin");
    const existing = await create(customerId, { vin: "VIN 123" });
    const suggestions = await api(
      "get",
      "/api/v1/vehicles?search=vin123",
    ).expect(200);
    expect(suggestions.body.items).toEqual([
      expect.objectContaining({ id: existing.body.id, vin: "VIN 123" }),
    ]);
    const before = await f.owner.query(
      "SELECT count(*)::int AS n FROM vehicle WHERE tenant_id=$1",
      [f.a.id],
    );
    const conflict = await api("post", "/api/v1/vehicles")
      .send({ customerId, vehicle: { ...vehicle, vin: "vin123" } })
      .expect(409);
    expect(
      await f.owner.query(
        "SELECT id FROM audit_event WHERE tenant_id=$1 AND request_id=$2",
        [f.a.id, conflict.headers["x-request-id"]],
      ),
    ).toEqual([]);
    const after = await f.owner.query(
      "SELECT count(*)::int AS n FROM vehicle WHERE tenant_id=$1",
      [f.a.id],
    );
    expect(after).toEqual(before);
    await api("post", "/api/v1/vehicles")
      .send({ customerId: "999999999", vehicle })
      .expect(404);
    expect(
      await f.owner.query(
        "SELECT count(*)::int AS n FROM vehicle WHERE tenant_id=$1",
        [f.a.id],
      ),
    ).toEqual(before);
  });
  it("restores only eligible vehicles and rejects a reused normalized VIN without an audit write", async () => {
    const customerId = await customer("Archived vehicle");
    const archived = await create(customerId, {
      plate: "ARCHIVED-PLATE",
      vin: "Archived VIN",
    });
    const id = archived.body.id as string;
    const normal = `/api/v1/vehicles/${id}`;
    const remove = `${normal}/delete`;
    const trash = "/api/v1/trash/vehicles";
    const detail = `${trash}/${id}`;
    const restore = `${detail}/restore`;
    const grant = (key: string) =>
      f.owner.query(
        "INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [f.a.id, f.a.customRole, key, f.system],
      );
    const original = await api("get", normal).expect(200);
    const anonymous = request(app.getHttpServer());
    await anonymous.get(trash).expect(401);
    await anonymous.get(detail).expect(401);
    await anonymous.post(remove).send({ version: "1" }).expect(401);
    await anonymous.post(restore).send({ version: "2" }).expect(401);
    await api("post", remove, readerToken).send({ version: "1" }).expect(403);
    await grant("trash.read");
    await api("get", trash, readerToken).expect(403);
    await grant("vehicle.delete");
    await api("get", detail).expect(404);
    await api("post", remove).send({ version: 1 }).expect(400);
    await api("post", remove).send({ version: "2" }).expect(409);
    await api("post", remove, tokenB, f.b.id, f.b.location)
      .send({ version: "1" })
      .expect(404);
    const deleted = await api("post", remove, readerToken)
      .send({ version: "1" })
      .expect(200, { id, version: "2" });
    const list = await api(
      "get",
      "/api/v1/vehicles?search=ARCHIVED-PLATE",
    ).expect(200);
    expect(list.body.items).toEqual([]);
    await api("get", `/api/v1/vehicles/${archived.body.id}`).expect(404);
    const trashed = await api(
      "get",
      detail,
      tokenA,
      f.a.id,
      f.a.otherLocation,
    ).expect(200);
    expect(trashed.body).toMatchObject({
      id,
      version: "2",
      deletedAt: expect.stringMatching(/Z$/),
      deletedBy: f.a.readerActor,
      associations: original.body.associations,
    });
    const page = await api("get", `${trash}?limit=1`, readerToken).expect(200);
    expect(page.body.items).toEqual([
      expect.objectContaining({ id, version: "2" }),
    ]);
    await api("get", `${trash}?limit=0`).expect(400);
    await api("get", `${trash}/01`).expect(400);
    await api("get", trash, readerToken, f.a.id, f.a.otherLocation).expect(403);
    await api("get", trash, tokenB, f.b.id, f.b.location).expect(200, {
      items: [],
    });
    await api("get", detail, tokenB, f.b.id, f.b.location).expect(404);
    await api("post", restore, tokenB, f.b.id, f.b.location)
      .send({ version: "2" })
      .expect(404);
    await api("post", restore, readerToken).send({ version: "2" }).expect(403);
    await grant("trash.restore");
    await api("post", restore, readerToken).send({ version: 2 }).expect(400);
    await api("post", restore, readerToken).send({ version: "1" }).expect(409);
    const replacement = await create(customerId, { vin: "archivedvin" });
    expect(replacement.body.id).not.toBe(id);
    const conflict = await api("post", restore, readerToken)
      .send({ version: "2" })
      .expect(409);
    expect(conflict.body.message).toBe("VIN already in use");
    expect(
      await f.owner.query(
        "SELECT id FROM audit_event WHERE tenant_id=$1 AND request_id=$2",
        [f.a.id, conflict.headers["x-request-id"]],
      ),
    ).toEqual([]);
    await api("get", detail).expect(200, trashed.body);
    await api("post", `/api/v1/vehicles/${replacement.body.id}/delete`)
      .send({ version: "1" })
      .expect(200);
    await f.owner.query(
      "UPDATE customer SET deleted_at=now(),deleted_by=$1,updated_at=now(),updated_by=$1 WHERE id=$2",
      [f.system, customerId],
    );
    const missingCustomer = await api("post", restore, readerToken)
      .send({ version: "2" })
      .expect(409);
    expect(missingCustomer.body.message).toBe(
      "Vehicle requires a current customer",
    );
    await f.owner.query(
      "UPDATE customer SET deleted_at=NULL,deleted_by=NULL,updated_at=now(),updated_by=$1 WHERE id=$2",
      [f.system, customerId],
    );
    const responses = await Promise.all(
      [1, 2].map(() =>
        api("post", restore, readerToken).send({ version: "2" }),
      ),
    );
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    const restored = responses.find(({ status }) => status === 200)!;
    expect(restored.body).toEqual({ id, version: "3" });
    await api("get", detail).expect(404);
    await api("get", normal).expect(200, { ...original.body, version: "3" });
    const events = await f.owner.query(
      `SELECT action, created_by, request_id, before_data, after_data FROM audit_event
       WHERE tenant_id=$1 AND subject_type='vehicle' AND subject_id=$2 AND action IN ('delete','restore') ORDER BY id`,
      [f.a.id, id],
    );
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      action: "delete",
      created_by: f.a.readerActor,
      request_id: deleted.headers["x-request-id"],
      before_data: { deleted_at: null },
      after_data: { deleted_at: expect.any(String) },
    });
    expect(events[1]).toMatchObject({
      action: "restore",
      created_by: f.a.readerActor,
      request_id: restored.headers["x-request-id"],
      before_data: { deleted_at: expect.any(String) },
      after_data: { deleted_at: null, deleted_by: null },
    });
    const { body: spec } = await anonymous
      .get("/api/v1/openapi.json")
      .expect(200);
    expect(
      spec.paths["/api/v1/vehicles/{id}/delete"].post.responses["200"],
    ).toBeDefined();
    expect(spec.paths[trash].get.responses["200"].content).toBeDefined();
    expect(spec.paths[`${trash}/{id}`].get.responses["404"]).toBeDefined();
    expect(
      spec.paths[`${trash}/{id}/restore`].post.responses["409"],
    ).toBeDefined();
  });
  it("keeps effective dated history and serializes competing association changes", async () => {
    const firstCustomer = await customer("Original");
    const secondCustomer = await customer("Next");
    const thirdCustomer = await customer("Other");
    const created = await create(firstCustomer);
    const id = created.body.id as string;
    const result = await Promise.all(
      [secondCustomer, thirdCustomer].map((customerId) =>
        api("post", `/api/v1/vehicles/${id}/customer`).send({
          version: created.body.version,
          customerId,
        }),
      ),
    );
    expect(result.map((x) => x.status).sort()).toEqual([201, 409]);
    const detail = await api("get", `/api/v1/vehicles/${id}`).expect(200);
    expect(detail.body.version).toBe("2");
    expect(detail.body.associations).toHaveLength(2);
    const old = detail.body.associations.find(
      (x: { customerId: string }) => x.customerId === firstCustomer,
    );
    const current = detail.body.associations.find(
      (x: { validTo: string | null }) => x.validTo === null,
    );
    expect(new Date(old.validTo).getTime()).toBeGreaterThan(
      new Date(old.validFrom).getTime(),
    );
    expect(current.validFrom).toBe(old.validTo);
    const events = await f.owner.query(
      "SELECT action,created_by,request_id FROM audit_event WHERE tenant_id=$1 AND subject_type='vehicle_customer' AND request_id=$2 ORDER BY id",
      [f.a.id, result.find((x) => x.status === 201)!.headers["x-request-id"]],
    );
    expect(events).toHaveLength(2);
    expect(
      events.every(
        (row: { created_by: string }) => row.created_by === f.a.actor,
      ),
    ).toBe(true);
    await api("patch", `/api/v1/vehicles/${id}`)
      .send({ version: "1", vehicle })
      .expect(409);
    await api("patch", `/api/v1/vehicles/${id}`)
      .send({ version: "2", vehicle: { ...vehicle, plate: "CH-123" } })
      .expect(200);
  });
  it("enforces each permission and immediately reflects revocation", async () => {
    const customerId = await customer("Permission");
    const created = await create(customerId);
    const id = created.body.id as string;
    await api("get", "/api/v1/vehicles", readerToken).expect(200);
    await api("get", `/api/v1/vehicles/${id}`, readerToken).expect(200);
    for (const [key, method, path, body] of [
      ["vehicle.read", "get", `/api/v1/vehicles/${id}`, null],
      ["vehicle.read", "get", "/api/v1/vehicles", null],
      ["vehicle.create", "post", "/api/v1/vehicles", { customerId, vehicle }],
      [
        "vehicle.update_open",
        "patch",
        `/api/v1/vehicles/${id}`,
        { version: "1", vehicle },
      ],
      [
        "vehicle.update_open",
        "post",
        `/api/v1/vehicles/${id}/customer`,
        { version: "1", customerId },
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
  it("rejects invalid or unauthenticated requests and stale association versions", async () => {
    const customerId = await customer("Validation");
    const created = await create(customerId);
    await request(app.getHttpServer()).get("/api/v1/vehicles").expect(401);
    await api("post", "/api/v1/vehicles")
      .send({ customerId, vehicle: { ...vehicle, plate: " " } })
      .expect(400);
    await api("post", `/api/v1/vehicles/${created.body.id}/customer`)
      .send({ customerId, version: "99" })
      .expect(409);
    await api("get", `/api/v1/vehicles/${created.body.id}`)
      .set("X-Tenant-Id", "01")
      .expect(400);
  });
  async function markDelivered(vehicleId: string, customerId: string) {
    const user = (
      await f.owner.query("SELECT app_user_id FROM actor WHERE id=$1", [
        f.a.actor,
      ])
    )[0].app_user_id;
    await f.owner.startTransaction();
    try {
      const [visit] = await f.owner.query(
        "INSERT INTO service_visit (tenant_id,location_id,customer_id,vehicle_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,result_summary,status,closed_at,created_at,created_by) VALUES ($1,$2,$3,$4,'Delivered','GB / 12-ABC',1,'Service','Done','closed',now(),now(),$5) RETURNING id",
        [f.a.id, f.a.otherLocation, customerId, vehicleId, f.system],
      );
      await f.owner.query(
        "INSERT INTO visit_handover (tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES ($1,$2,'dropoff','Dropoff','123',$3,now(),$4),($1,$2,'pickup','Pickup',NULL,$3,now(),$4)",
        [f.a.id, visit.id, user, f.system],
      );
      await f.owner.commitTransaction();
      return visit.id as string;
    } catch (error) {
      await f.owner.rollbackTransaction();
      throw error;
    }
  }
  it("rejects ordinary changes after a completed pickup", async () => {
    const customerId = await customer("Delivered");
    const other = await customer("Replacement");
    const created = await create(customerId);
    await markDelivered(created.body.id, customerId);
    await api("post", `/api/v1/vehicles/${created.body.id}/delete`)
      .send({ version: created.body.version })
      .expect(409);
    await api("patch", `/api/v1/vehicles/${created.body.id}`)
      .send({ version: created.body.version, vehicle })
      .expect(409);
    await api("post", `/api/v1/vehicles/${created.body.id}/customer`)
      .send({ version: created.body.version, customerId: other })
      .expect(409);
    const result = await api(
      "get",
      `/api/v1/vehicles/${created.body.id}`,
    ).expect(200);
    expect(result.body.version).toBe(created.body.version);
    expect(result.body.delivered).toBe(true);
    expect(result.body.associations).toHaveLength(1);
  });
  it("blocks deletion for live references at another location and preserves canceled history", async () => {
    const customerId = await customer("Vehicle reference");
    const { body: created } = await create(customerId);
    const id = created.id as string;
    const remove = () =>
      api("post", `/api/v1/vehicles/${id}/delete`).send({ version: "1" });
    const { owner } = f;
    const [appointment] = await owner.query(
      `INSERT INTO appointment (tenant_id,location_id,customer_id,vehicle_id,contact_name,contact_phone,scheduled_at,reason,status,created_at,created_by)
       VALUES ($1,$2,$3,$4,'Test','555',now(),'Test','scheduled',now(),$5) RETURNING id`,
      [f.a.id, f.a.otherLocation, customerId, id, f.a.actor],
    );
    await remove().expect(409);
    await owner.query(
      "UPDATE appointment SET status='canceled',updated_at=now(),updated_by=$1 WHERE id=$2",
      [f.a.actor, appointment.id],
    );
    await owner.startTransaction();
    let visit: { id: string };
    try {
      [visit] = await owner.query(
        `INSERT INTO service_visit (tenant_id,location_id,customer_id,vehicle_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by)
         VALUES ($1,$2,$3,$4,'Fixture','GB / 12-ABC',1,'Test','open',now(),$5) RETURNING id`,
        [f.a.id, f.a.otherLocation, customerId, id, f.a.actor],
      );
      await owner.query(
        `INSERT INTO visit_handover (tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by)
         SELECT $1,$2,'dropoff','Test','555',app_user_id,now(),id FROM actor WHERE id=$3`,
        [f.a.id, visit.id, f.a.actor],
      );
      await owner.commitTransaction();
    } catch (error) {
      await owner.rollbackTransaction();
      throw error;
    }
    await remove().expect(409);
    await owner.query(
      "UPDATE service_visit SET status='canceled',cancellation_reason='Test',updated_at=now(),updated_by=$1 WHERE id=$2",
      [f.a.actor, visit.id],
    );
    await remove().expect(200, { id, version: "2" });
    const [history] = await owner.query(
      "SELECT vehicle_id, customer_id, plate_snapshot, status FROM service_visit WHERE id=$1",
      [visit.id],
    );
    expect(history).toEqual({
      vehicle_id: id,
      customer_id: customerId,
      plate_snapshot: "GB / 12-ABC",
      status: "canceled",
    });
  });

  it("previews and amends delivered master data with version and audit guards", async () => {
    const customerId = await customer("Amendment");
    const { body: original } = await create(customerId, { model: "Original" });
    const path = `/api/v1/vehicles/${original.id}`;
    const previewPath = `${path}/amend/preview`;
    const amendPath = `${path}/amend`;
    const proposal = {
      version: original.version,
      vehicle: { ...vehicle, plate: "  GB / 99-XYZ  ", model: "  Corrected " },
    };
    const amendment = { ...proposal, reason: "  Correct plate and model  " };
    await api("post", previewPath).send(proposal).expect(409);
    await api("post", amendPath).send(amendment).expect(409);
    const visitId = await markDelivered(original.id, customerId);
    const { body: delivered } = await api("get", path).expect(200);
    const auditIds = () =>
      f.owner.query(
        "SELECT id FROM audit_event WHERE subject_type='vehicle' AND subject_id=$1 ORDER BY id",
        [original.id],
      );
    const before = await auditIds();
    expect(before.length).toBeGreaterThan(0);
    await api("get", path, readerToken).expect(200);
    for (const [route, body] of [
      [previewPath, proposal],
      [amendPath, amendment],
    ] as const) {
      await api("post", route, readerToken).send(body).expect(403);
      await api("post", route, tokenA, f.a.id, f.b.location)
        .send(body)
        .expect(403);
      await api("post", route, tokenB, f.b.id, f.b.location)
        .send(body)
        .expect(404);
      await api("post", route)
        .send({ ...body, version: "99" })
        .expect(409);
      await request(app.getHttpServer()).post(route).send(body).expect(401);
    }
    await api("post", amendPath).send(proposal).expect(400);
    await api("post", amendPath)
      .send({ ...amendment, reason: " " })
      .expect(400);
    await api("post", previewPath)
      .send({ ...proposal, vehicle: { ...vehicle, model: "Original" } })
      .expect(400);

    const preview = await api("post", previewPath).send(proposal).expect(200);
    expect(preview.headers["cache-control"]).toBe("no-store");
    const fields = {
      status: "active",
      vin: null,
      plateCountry: null,
      make: null,
    };
    expect(preview.body).toEqual({
      id: original.id,
      version: original.version,
      currentVehicle: { ...fields, plate: original.plate, model: "Original" },
      proposedVehicle: { ...fields, plate: "GB / 99-XYZ", model: "Corrected" },
    });
    const previewRequest = preview.headers["x-request-id"];
    expect(previewRequest).toEqual(expect.any(String));
    expect(
      await f.owner.query("SELECT id FROM audit_event WHERE request_id=$1", [
        previewRequest,
      ]),
    ).toEqual([]);
    expect(await auditIds()).toEqual(before);
    expect((await api("get", path).expect(200)).body).toEqual(delivered);

    await f.owner.query(`
      CREATE FUNCTION reject_vehicle_amendment_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'injected vehicle amendment audit failure'; END $$;
      CREATE TRIGGER reject_vehicle_amendment_audit BEFORE INSERT ON audit_event
      FOR EACH ROW WHEN (NEW.action = 'vehicle.amend_delivered')
      EXECUTE FUNCTION reject_vehicle_amendment_audit();
    `);
    try {
      await api("post", amendPath).send(amendment).expect(500);
    } finally {
      await f.owner.query(`
        DROP TRIGGER reject_vehicle_amendment_audit ON audit_event;
        DROP FUNCTION reject_vehicle_amendment_audit();
      `);
    }
    expect(await auditIds()).toEqual(before);
    expect((await api("get", path).expect(200)).body).toEqual(delivered);

    const attempts = await Promise.all([
      api("post", amendPath).send(amendment),
      api("post", amendPath).send(amendment),
    ]);
    expect(attempts.map((attempt) => attempt.status).sort()).toEqual([
      200, 409,
    ]);
    const saved = attempts.find((attempt) => attempt.status === 200)!;
    expect(saved.body).toEqual({
      ...preview.body.proposedVehicle,
      id: original.id,
      version: (BigInt(original.version) + 1n).toString(),
    });
    await api("post", amendPath).send(amendment).expect(409);
    await api("post", previewPath).send(proposal).expect(409);
    expect((await api("get", path).expect(200)).body).toEqual({
      ...delivered,
      ...saved.body,
    });
    const events = await f.owner.query(
      `SELECT action, subject_type, subject_id, created_by, reason, request_id, before_data, after_data
       FROM audit_event WHERE request_id=$1`,
      [saved.headers["x-request-id"]],
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: "vehicle.amend_delivered",
      subject_type: "vehicle",
      subject_id: original.id,
      created_by: f.a.actor,
      reason: "Correct plate and model",
      request_id: saved.headers["x-request-id"],
      before_data: { plate: original.plate, model: "Original" },
      after_data: { plate: "GB / 99-XYZ", model: "Corrected" },
    });
    expect(
      await f.owner.query(
        "SELECT plate_snapshot FROM service_visit WHERE id=$1",
        [visitId],
      ),
    ).toEqual([{ plate_snapshot: original.plate }]);
    const { body: spec } = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    expect(
      spec.paths["/api/v1/vehicles/{id}/amend/preview"].post.responses["200"]
        .content["application/json"].schema.$ref,
    ).toBe("#/components/schemas/VehicleAmendmentPreviewResponse");
    expect(
      spec.paths["/api/v1/vehicles/{id}/amend"].post.requestBody.content[
        "application/json"
      ].schema.$ref,
    ).toBe("#/components/schemas/AmendDeliveredVehicleDto");
  });
});
