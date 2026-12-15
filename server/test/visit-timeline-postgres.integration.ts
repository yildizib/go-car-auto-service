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
import { VisitModule } from "../src/adapters/http/visit/module";
import { ScopedVisits } from "../src/adapters/persistence/visit/scoped-visits";
import { VisitService } from "../src/application/visit/service";
import { ServiceHistoryModule } from "../src/adapters/http/service-history/module";
import { ScopedServiceHistory } from "../src/adapters/persistence/history/service-history.repository";
import { OperationsModule } from "../src/adapters/http/operations/module";
import { ScopedOperations } from "../src/adapters/persistence/operations/scoped-operations";
import { OperationService } from "../src/application/operations/service";
import { configureApp } from "../src/app";

describe("service history and visit timeline with PostgreSQL and authenticated HTTP", () => {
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
    foreignVisit: string,
    vehicle: string,
    deletedCustomer: string,
    deletedVehicle: string,
    person: string,
    organization: string,
    organizationVisit: string,
    foreignVehicle: string,
    foreignCustomer: string,
    operation: string;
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

    const selectTenant = (tenantId: string) =>
      f.owner.query(
        "SELECT set_config('app.tenant_id',$1,false),set_config('app.request_id',$2,false)",
        [tenantId, randomUUID()],
      );
    const insertVisit = async (
      t: typeof f.a,
      customerId: string,
      vehicleId: string,
      snapshot: string,
      plate: string,
      locationId: string,
      createdAt: string,
    ) => {
      return f.owner.manager.transaction(async (manager) => {
        const [row] = await manager.query(
          "INSERT INTO service_visit (tenant_id,location_id,customer_id,vehicle_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by) VALUES ($1,$2,$3,$4,$5,$6,1,'Private complaint','open',$7,$8) RETURNING id",
          [
            t.id,
            locationId,
            customerId,
            vehicleId,
            snapshot,
            plate,
            createdAt,
            f.system,
          ],
        );
        await manager.query(
          "INSERT INTO visit_handover (tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES ($1,$2,'dropoff','Private','123',(SELECT app_user_id FROM actor WHERE id=$3),$4,$5)",
          [t.id, row.id, t.actor, createdAt, f.system],
        );
        return row.id as string;
      });
    };
    const makeVisit = async (t: typeof f.a, plate: string) => {
      await selectTenant(t.id);
      const [{ id: customerId }] = (await f.owner.query(
        "INSERT INTO customer (tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','Test','Person','123','active',now(),$2) RETURNING id",
        [t.id, f.system],
      )) as { id: string }[];
      const [{ id: vehicleId }] = (await f.owner.query(
        "INSERT INTO vehicle (tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES ($1,$2,$2,'inactive',now(),$3) RETURNING id",
        [t.id, plate, f.system],
      )) as { id: string }[];
      const visitId = await insertVisit(
        t,
        customerId,
        vehicleId,
        "Test Person",
        plate,
        t.otherLocation,
        "2020-01-01T00:00:00.123456Z",
      );
      return { customerId, vehicleId, visitId };
    };
    ({
      visitId: visit,
      customerId: deletedCustomer,
      vehicleId: vehicle,
    } = await makeVisit(f.a, "TIMELINEA1"));
    ({
      visitId: otherVisit,
      customerId: person,
      vehicleId: deletedVehicle,
    } = await makeVisit(f.a, "TIMELINEA2"));
    ({
      visitId: foreignVisit,
      customerId: foreignCustomer,
      vehicleId: foreignVehicle,
    } = await makeVisit(f.b, "TIMELINEB1"));
    await selectTenant(f.a.id);
    organization = await f.owner.manager.transaction(async (manager) => {
      const [{ id }] = (await manager.query(
        "INSERT INTO customer (tenant_id,kind,organization_name,tax_id,status,created_at,created_by) VALUES ($1,'organization','Example Fleet','sensitive tax ID','active',now(),$2) RETURNING id",
        [f.a.id, f.system],
      )) as { id: string }[];
      await manager.query(
        "INSERT INTO customer_contact (tenant_id,customer_id,full_name,phone,is_primary,created_at,created_by) VALUES ($1,$2,'Private Contact','123',true,now(),$3)",
        [f.a.id, id, f.system],
      );
      return id;
    });
    await f.owner.query(
      `INSERT INTO vehicle_customer (tenant_id,vehicle_id,customer_id,valid_from,valid_to,created_at,created_by)
        VALUES ($1,$2,$3,'2020-01-01','2021-01-01',now(),$6),
               ($1,$2,$4,'2021-01-01',NULL,now(),$6),
               ($1,$5,$7,'2020-01-01',NULL,now(),$6)`,
      [
        f.a.id,
        vehicle,
        deletedCustomer,
        organization,
        deletedVehicle,
        f.system,
        person,
      ],
    );
    organizationVisit = await insertVisit(
      f.a,
      organization,
      vehicle,
      "Fleet at intake",
      "PLATE-AT-INTAKE",
      f.a.location,
      "2021-02-01T00:00:00.123456Z",
    );
    await f.owner.query(
      "UPDATE customer SET deleted_at=now(),deleted_by=$1,updated_at=now(),updated_by=$1 WHERE id=$2",
      [f.system, deletedCustomer],
    );
    await f.owner.query(
      "UPDATE vehicle SET deleted_at=now(),deleted_by=$1,updated_at=now(),updated_by=$1 WHERE id=$2",
      [f.system, deletedVehicle],
    );
    const [operationRow] = (await f.owner.query(
      "INSERT INTO service_operation (tenant_id,visit_id,kind,title,created_at,created_by) VALUES ($1,$2,'free','Brake inspection',now(),$3) RETURNING id",
      [f.a.id, visit, f.system],
    )) as { id: string }[];
    operation = operationRow.id;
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

    const tenantSource = { role: "tenant" as const, dataSource: tenant };
    const module = await Test.createTestingModule({
      imports: [
        VisitModule.register(
          new VisitService(new ScopedVisits(context, tenantSource, auth)),
        ),
        ServiceHistoryModule.register(
          new ScopedServiceHistory(context, tenantSource),
        ),
        OperationsModule.register(
          new OperationService(new ScopedOperations(context, tenantSource)),
        ),
        VisitTimelineModule.register(
          new VisitTimelineService(
            new ScopedVisitTimeline(context, tenantSource),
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

  it("shows actual visit locations, immutable intake snapshots and existing drill-downs", async () => {
    const path = `/api/v1/vehicles/${vehicle}/history/visits`;
    const response = await get(path)
      .expect("Cache-Control", "no-store")
      .expect(200);
    expect(response.body.items).toEqual([
      expect.objectContaining({
        id: organizationVisit,
        locationId: f.a.location,
        locationName: "primary",
        customerId: organization,
        customerName: "Fleet at intake",
        plate: "PLATE-AT-INTAKE",
        customerDeleted: false,
        vehicleDeleted: false,
      }),
      expect.objectContaining({
        id: visit,
        locationId: f.a.otherLocation,
        locationName: "other",
        customerId: deletedCustomer,
        customerName: "Test Person",
        customerDeleted: true,
      }),
    ]);
    await get(path)
      .query({
        locationId: f.a.otherLocation,
        status: "open",
        from: "2020-01-01T03:00:00.123456+03:00",
        to: "2021-02-01T00:00:00.123456Z",
      })
      .expect(200, { items: [response.body.items[1]] });
    await get(path)
      .query({ limit: 1, offset: 1 })
      .expect(200, { items: [response.body.items[1]] });
    await get(path).query({ status: "closed" }).expect(200, { items: [] });
    await get(path)
      .query({ locationId: f.b.otherLocation })
      .expect(200, { items: [] });
    const company = await get(
      `/api/v1/customers/${organization}/history/visits`,
    ).expect(200);
    expect(company.body.items).toEqual([response.body.items[0]]);
    const individual = await get(
      `/api/v1/customers/${person}/history/visits`,
    ).expect(200);
    expect(individual.body.items).toEqual([
      expect.objectContaining({
        id: otherVisit,
        vehicleId: deletedVehicle,
        vehicleDeleted: true,
      }),
    ]);
    const drillDown = `/api/v1/visits/${response.body.items[1].id}`;
    const operations = await get(`${drillDown}/operations`).expect(200);
    expect(operations.body.items).toEqual([
      expect.objectContaining({ id: operation, title: "Brake inspection" }),
    ]);
    await get(`${drillDown}/operations/${operation}`).expect(200);
    const timeline = await get(
      `${drillDown}/timeline/${groupedRequest}`,
    ).expect(200);
    expect(timeline.body.actorName).toBe("Historical actor");
    expect(JSON.stringify(timeline.body)).not.toMatch(/private/i);
  });

  it("returns current and prior associations with limited deleted references", async () => {
    const path = `/api/v1/vehicles/${vehicle}/history/associations`;
    const response = await get(path).expect(200);
    expect(response.body.items).toEqual([
      expect.objectContaining({
        customerId: organization,
        customerKind: "organization",
        customerName: "Example Fleet",
        vehicleId: vehicle,
        customerDeleted: false,
        vehicleDeleted: false,
        validFrom: "2021-01-01T00:00:00.000000Z",
        validTo: null,
      }),
      expect.objectContaining({
        customerId: deletedCustomer,
        customerKind: "person",
        customerName: "Test Person",
        customerDeleted: true,
        validTo: "2021-01-01T00:00:00.000000Z",
      }),
    ]);
    expect(JSON.stringify(response.body)).not.toMatch(/tax|private|phone/i);
    await get(path)
      .query({ state: "current" })
      .expect(200, { items: [response.body.items[0]] });
    await get(path)
      .query({ state: "prior" })
      .expect(200, { items: [response.body.items[1]] });
    await get(path)
      .query({ limit: 1, offset: 1 })
      .expect(200, { items: [response.body.items[1]] });
    const individual = await get(
      `/api/v1/customers/${person}/history/associations`,
    ).expect(200);
    expect(individual.body.items).toEqual([
      expect.objectContaining({
        vehicleId: deletedVehicle,
        vehicleDeleted: true,
      }),
    ]);
  });

  it("hides deleted roots and foreign IDs and publishes the bounded OpenAPI contract", async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/vehicles/${vehicle}/history/visits`)
      .expect(401);
    await get("/api/v1/customers/invalid/history/associations").expect(400);
    for (const resource of ["visits", "associations"]) {
      await get(
        `/api/v1/vehicles/${foreignVehicle}/history/${resource}`,
      ).expect(404);
      await get(
        `/api/v1/customers/${foreignCustomer}/history/${resource}`,
      ).expect(404);
      await get(
        `/api/v1/customers/${deletedCustomer}/history/${resource}`,
      ).expect(404);
      await get(
        `/api/v1/vehicles/${deletedVehicle}/history/${resource}`,
      ).expect(404);
      await get(
        `/api/v1/vehicles/${vehicle}/history/${resource}`,
        token,
        f.a.otherLocation,
      ).expect(403);
      await get(
        `/api/v1/vehicles/${vehicle}/history/${resource}?limit=101`,
      ).expect(400);
    }
    const api = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    for (const root of ["customers", "vehicles"]) {
      const visits = api.body.paths[`/api/v1/${root}/{id}/history/visits`].get;
      const associations =
        api.body.paths[`/api/v1/${root}/{id}/history/associations`].get;
      expect(visits.security).toEqual([{ staffAccess: [] }]);
      expect(visits.parameters).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: "locationId" }),
          expect.objectContaining({
            name: "limit",
            schema: expect.objectContaining({ maximum: 100 }),
          }),
        ]),
      );
      expect(associations.parameters).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: "state",
            schema: expect.objectContaining({ enum: ["current", "prior"] }),
          }),
        ]),
      );
    }
  });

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
    const history = `/api/v1/vehicles/${vehicle}/history`;
    await get(`${history}/visits`, deniedToken).expect(403);
    await grant("history.read");
    await get(path, deniedToken).expect(403);
    await get(`${path}/${groupedRequest}`, deniedToken).expect(403);
    await grant("vehicle.read");
    await get(`${history}/visits`, deniedToken).expect(403);
    await grant("visit.read");
    await get(`${history}/visits`, deniedToken).expect(200);
    await get(
      `/api/v1/customers/${organization}/history/visits`,
      deniedToken,
    ).expect(403);
    await get(`${history}/associations`, deniedToken).expect(403);
    await grant("customer.read");
    await get(`${history}/associations`, deniedToken).expect(200);
    const page = await get(path, deniedToken).query({ limit: "1" }).expect(200);
    expect(page.body.nextCursor).toBeTruthy();
    await get(`${path}/${groupedRequest}`, deniedToken).expect(200);
    await f.owner.query(
      "UPDATE role_permission SET deleted_at=now(),deleted_by=$1 WHERE tenant_id=$2 AND role_id=$3 AND permission_key='history.read'",
      [f.system, f.a.id, f.a.customRole],
    );
    await get(path, deniedToken).expect(403);
    await get(`${history}/visits`, deniedToken).expect(403);
    await get(`${history}/associations`, deniedToken).expect(403);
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

  it("reads completed pickup, operation history and its audit group from another location", async () => {
    const [staffMember] = await f.owner.query(
      `SELECT m.id, m.display_name FROM tenant_membership m
       JOIN actor a ON a.app_user_id=m.user_id
       WHERE m.tenant_id=$1 AND a.id=$2`,
      [f.a.id, f.a.actor],
    );
    await f.owner.query(
      `INSERT INTO membership_location(tenant_id,membership_id,location_id,created_at,created_by)
       VALUES ($1,$2,$3,now(),$4)`,
      [f.a.id, staffMember.id, f.a.otherLocation, f.system],
    );
    const operationPath = `/api/v1/visits/${organizationVisit}/operations`;
    const post = (path: string) =>
      request(app.getHttpServer())
        .post(path)
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Id", f.a.id)
        .set("X-Location-Id", f.a.location);
    const operation = await post(operationPath)
      .send({ kind: "free", title: "Inspection", note: "Checked seal" })
      .expect(201);
    const closed = await post(`/api/v1/visits/${organizationVisit}/close`)
      .send({
        version: "1",
        resultSummary: "Completed",
        pickupName: "Collector",
      })
      .expect(200);
    const closedHistory = await get(
      `/api/v1/customers/${organization}/history/visits`,
      token,
      f.a.otherLocation,
    )
      .query({ status: "closed" })
      .expect(200);
    expect(closedHistory.body.items).toMatchObject([
      {
        id: organizationVisit,
        locationId: f.a.location,
        locationName: "primary",
        status: "closed",
        closedAt: closed.body.closedAt,
      },
    ]);
    const detail = await get(
      `/api/v1/visits/${organizationVisit}`,
      token,
      f.a.otherLocation,
    ).expect(200);
    expect(detail.body.handovers).toContainEqual(
      expect.objectContaining({ kind: "pickup", personName: "Collector" }),
    );
    await get(
      `${operationPath}/${operation.body.operation.id}`,
      token,
      f.a.otherLocation,
    ).expect(200, operation.body);

    const timeline = await get(
      `/api/v1/visits/${organizationVisit}/timeline/${closed.headers["x-request-id"]}`,
      token,
      f.a.otherLocation,
    ).expect(200);
    expect(timeline.body.actorName).toBe(staffMember.display_name);
    expect(timeline.body.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: "visit.close",
          subjectType: "service_visit",
        }),
        expect.objectContaining({
          action: "visit.close",
          subjectType: "visit_handover",
        }),
      ]),
    );
  });
});
