import "reflect-metadata";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { DataSource } from "typeorm";
import request from "supertest";
import { configureApp } from "../src/app";
import { CustomerService } from "../src/application/customer/service";
import { ScopedCustomers } from "../src/adapters/persistence/customer/scoped-customers";
import { CustomerModule } from "../src/adapters/http/customer/module";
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

describe("customer API on PostgreSQL", () => {
  jest.setTimeout(60000);
  let f: TwoTenantFixture,
    staffDb: DataSource,
    tenantDb: DataSource,
    app: INestApplication;
  let auth: StaffAuthService,
    tokenA: string,
    tokenB: string,
    readerToken: string;
  const role = `customer_staff_${randomBytes(8).toString("hex")}`;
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
    for (const key of ["customer.read", "customer.create", "customer.update"])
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
        CustomerModule.register(
          new CustomerService(
            new ScopedCustomers(context, {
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
  const person = {
    kind: "person",
    firstName: "Ada",
    lastName: "Lovelace",
    phone: "12345",
    email: null,
    nationalId: "secret",
    status: "active",
  };
  function api(
    method: "get" | "post" | "patch",
    path: string,
    token: string,
    tenant: string,
    location: string,
  ) {
    const agent = request(app.getHttpServer());
    return agent[method](path)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Tenant-Id", tenant)
      .set("X-Location-Id", location);
  }
  it("lists the expected customers for an authorized staff request", async () => {
    const matchingCustomer = {
      kind: "person",
      firstName: "Grace",
      lastName: "ListVerification",
      phone: "700001",
      email: null,
      status: "active",
    };
    const { body: created } = await api(
      "post",
      "/api/v1/customers",
      tokenA,
      f.a.id,
      f.a.location,
    )
      .send({ customer: matchingCustomer })
      .expect(201);
    await api("post", "/api/v1/customers", tokenB, f.b.id, f.b.location)
      .send({ customer: { ...matchingCustomer, firstName: "Other" } })
      .expect(201);

    await api("get", "/api/v1/customers", tokenA, f.a.id, f.a.location)
      .query({ search: matchingCustomer.lastName })
      .expect(200, {
        items: [
          {
            id: created.id,
            version: created.version,
            ...matchingCustomer,
            organizationName: null,
          },
        ],
      });
  });
  it("returns and persists updated contact details for authorized staff", async () => {
    const { body: customer } = await api(
      "post",
      "/api/v1/customers",
      tokenA,
      f.a.id,
      f.a.location,
    )
      .send({
        customer: { ...person, lastName: "ContactUpdate", phone: "700002" },
      })
      .expect(201);
    const customerPath = `/api/v1/customers/${customer.id}`;
    const contactsPath = `${customerPath}/contacts`;
    const originalContact = {
      fullName: "Original Contact",
      phone: "700003",
      isPrimary: true,
    };
    const { body: contact } = await api(
      "post",
      contactsPath,
      tokenA,
      f.a.id,
      f.a.location,
    )
      .send(originalContact)
      .expect(201);
    const updated = {
      fullName: "Updated Contact",
      phone: "700004",
      email: "updated@example.test",
      isPrimary: true,
    };
    const expected = {
      id: contact.id,
      ...updated,
      version: (BigInt(contact.version) + 1n).toString(),
    };

    const contactPath = `${contactsPath}/${contact.id}`;
    const update = { version: contact.version, contact: updated };
    await api("patch", contactPath, tokenA, f.a.id, f.a.location)
      .send(update)
      .expect(200, expected);
    await api("get", customerPath, tokenA, f.a.id, f.a.location)
      .expect(200)
      .expect(({ body }) => expect(body.contacts).toEqual([expected]));

    const grants = [
      f.a.id,
      f.a.customRole,
      f.system,
      ["customer.read", "customer.update"],
    ];
    await f.owner.query(
      "UPDATE role_permission SET deleted_at=now(),deleted_by=$3,updated_at=now(),updated_by=$3 WHERE tenant_id=$1 AND role_id=$2 AND permission_key=ANY($4::text[])",
      grants,
    );
    try {
      await api(
        "get",
        "/api/v1/customers/suggestions",
        readerToken,
        f.a.id,
        f.a.location,
      )
        .query({ search: "ContactUpdate" })
        .expect(403);
      await api("post", contactsPath, readerToken, f.a.id, f.a.location)
        .send(originalContact)
        .expect(403);
      await api("patch", contactPath, readerToken, f.a.id, f.a.location)
        .send({ ...update, version: expected.version })
        .expect(403);
    } finally {
      await f.owner.query(
        "UPDATE role_permission SET deleted_at=NULL,deleted_by=NULL,updated_at=now(),updated_by=$3 WHERE tenant_id=$1 AND role_id=$2 AND permission_key=ANY($4::text[])",
        grants,
      );
    }
  });
  it("creates, searches and reads across assigned locations but isolates tenants", async () => {
    const created = await api(
      "post",
      "/api/v1/customers",
      tokenA,
      f.a.id,
      f.a.location,
    )
      .send({ customer: person })
      .expect(201);
    expect(created.body).not.toHaveProperty("nationalId");
    const id = created.body.id as string;
    const other = await api(
      "get",
      `/api/v1/customers/${id}`,
      tokenA,
      f.a.id,
      f.a.otherLocation,
    ).expect(200);
    expect(other.body.firstName).toBe("Ada");
    expect(other.body).not.toHaveProperty("nationalId");
    const suggestions = await api(
      "get",
      "/api/v1/customers/suggestions?search=12345",
      tokenA,
      f.a.id,
      f.a.location,
    ).expect(200);
    expect(suggestions.body.items.map((x: { id: string }) => x.id)).toContain(
      id,
    );
    await api(
      "get",
      `/api/v1/customers/${id}`,
      tokenB,
      f.b.id,
      f.b.location,
    ).expect(404);
    await api(
      "get",
      `/api/v1/customers/${id}`,
      tokenA,
      f.a.id,
      f.b.location,
    ).expect(403);
    const audit = await f.owner.query(
      "SELECT action,created_by,request_id FROM audit_event WHERE tenant_id=$1 AND subject_type='customer' AND subject_id=$2 ORDER BY id",
      [f.a.id, id],
    );
    expect(audit.length).toBeGreaterThan(0);
    expect(audit[audit.length - 1].created_by).toBe(f.a.actor);
    expect(audit[audit.length - 1].request_id).toBe(
      created.headers["x-request-id"],
    );
  });
  it("rejects stale concurrent updates and reflects permission revocation", async () => {
    const created = await api(
      "post",
      "/api/v1/customers",
      tokenA,
      f.a.id,
      f.a.location,
    )
      .send({ customer: person })
      .expect(201);
    const id = created.body.id as string;
    const responses = await Promise.all(
      ["First", "Second"].map((firstName) =>
        api(
          "patch",
          `/api/v1/customers/${id}`,
          readerToken,
          f.a.id,
          f.a.location,
        ).send({
          version: created.body.version,
          customer: { ...person, firstName },
        }),
      ),
    );
    expect(responses.map((x) => x.status).sort()).toEqual([200, 409]);
    await f.owner.query(
      "UPDATE role_permission SET deleted_at=now(),deleted_by=$1,updated_at=now(),updated_by=$1 WHERE tenant_id=$2 AND role_id=$3 AND permission_key='customer.update'",
      [f.system, f.a.id, f.a.customRole],
    );
    await api(
      "patch",
      `/api/v1/customers/${id}`,
      readerToken,
      f.a.id,
      f.a.location,
    )
      .send({ version: "2", customer: person })
      .expect(403);
  });
  it("scopes customer trash, preserves contacts and audits one successful concurrent restore", async () => {
    const customers = "/api/v1/customers";
    const trash = "/api/v1/trash/customers";
    const local = (
      method: "get" | "post" | "patch",
      path: string,
      token = tokenA,
      location = f.a.location,
    ) => api(method, path, token, f.a.id, location);
    const grant = (key: string) =>
      f.owner.query(
        "INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [f.a.id, f.a.customRole, key, f.system],
      );
    const { body: organization } = await local("post", customers)
      .send({
        customer: {
          kind: "organization",
          organizationName: "Restore company",
          taxId: "private-tax",
          status: "active",
        },
        primaryContact: { fullName: "Primary", phone: "555", isPrimary: true },
      })
      .expect(201);
    const normal = `${customers}/${organization.id}`;
    const remove = `${normal}/delete`;
    const trashed = `${trash}/${organization.id}`;
    const restore = `${trashed}/restore`;
    const original = await local("get", normal).expect(200);
    const contact = original.body.contacts[0];
    const anonymous = request(app.getHttpServer());
    await anonymous.get(trash).expect(401);
    await anonymous.get(trashed).expect(401);
    await anonymous.post(remove).send({ version: "1" }).expect(401);
    await anonymous.post(restore).send({ version: "2" }).expect(401);
    await local("get", trashed).expect(404);
    await local("post", remove, readerToken).send({ version: "1" }).expect(403);
    await grant("trash.read");
    await local("get", trash, readerToken).expect(403);
    await grant("customer.delete");
    await local("post", remove).send({ version: 1 }).expect(400);
    await local("post", remove).send({ version: "2" }).expect(409);
    await api("post", remove, tokenB, f.b.id, f.b.location)
      .send({ version: "1" })
      .expect(404);
    const deleted = await local("post", remove, readerToken)
      .send({ version: "1" })
      .expect(200, { id: organization.id, version: "2" });
    await local("get", normal).expect(404);
    await local("patch", `${normal}/contacts/${contact.id}`)
      .send({
        version: contact.version,
        contact: { fullName: "Changed", phone: "555", isPrimary: true },
      })
      .expect(404);
    const entry = await local("get", trashed, tokenA, f.a.otherLocation).expect(
      200,
    );
    expect(entry.body).toMatchObject({
      id: organization.id,
      version: "2",
      deletedBy: f.a.readerActor,
      deletedAt: expect.stringMatching(/Z$/),
      contacts: original.body.contacts,
    });
    expect(entry.body).not.toHaveProperty("taxId");
    expect(entry.body).not.toHaveProperty("nationalId");
    const page = await local("get", `${trash}?limit=1`, readerToken).expect(
      200,
    );
    expect(page.body.items).toEqual([{ ...entry.body, contacts: undefined }]);
    await local("get", `${trash}?offset=1`).expect(200, { items: [] });
    await local("get", `${trash}?limit=0`).expect(400);
    await local("get", `${trash}/01`).expect(400);
    await local("get", trash, readerToken, f.a.otherLocation).expect(403);
    await api("get", trash, tokenB, f.b.id, f.b.location).expect(200, {
      items: [],
    });
    await api("get", trashed, tokenB, f.b.id, f.b.location).expect(404);
    await api("post", restore, tokenB, f.b.id, f.b.location)
      .send({ version: "2" })
      .expect(404);
    await local("post", restore, readerToken)
      .send({ version: "2" })
      .expect(403);
    await grant("trash.restore");
    await local("post", restore, readerToken)
      .send({ version: "1" })
      .expect(409);
    await local("post", restore, readerToken).send({ version: 2 }).expect(400);
    const setPrimary = (primary: boolean) =>
      f.owner.query(
        "UPDATE customer_contact SET is_primary=$1,updated_at=now(),updated_by=$2 WHERE id=$3",
        [primary, f.system, contact.id],
      );
    await setPrimary(false);
    const invalid = await local("post", restore, readerToken)
      .send({ version: "2" })
      .expect(409);
    expect(invalid.body.message).toBe(
      "Organization requires a primary contact",
    );
    await local("get", normal).expect(404);
    await setPrimary(true);

    const race = await Promise.all(
      [1, 2].map(() =>
        local("post", restore, readerToken).send({ version: "2" }),
      ),
    );
    expect(race.map(({ status }) => status).sort()).toEqual([200, 409]);
    const restored = race.find(({ status }) => status === 200)!;
    expect(restored.body).toEqual({ id: organization.id, version: "3" });
    await local("get", trashed).expect(404);
    const current = await local("get", normal).expect(200);
    expect(current.body).toEqual({ ...original.body, version: "3" });
    const events = await f.owner.query(
      `SELECT action, created_by, request_id, before_data, after_data FROM audit_event
       WHERE tenant_id=$1 AND subject_type='customer' AND subject_id=$2 AND action IN ('delete','restore') ORDER BY id`,
      [f.a.id, organization.id],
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
      spec.paths[`${customers}/{id}/delete`].post.responses["200"],
    ).toBeDefined();
    expect(spec.paths[trash].get.responses["200"].content).toBeDefined();
    expect(spec.paths[`${trash}/{id}`].get.responses["404"]).toBeDefined();
    expect(
      spec.paths[`${trash}/{id}/restore`].post.responses["409"],
    ).toBeDefined();
  });

  it("blocks customer deletion for active references across locations and preserves history", async () => {
    const local = (method: "get" | "post", path: string) =>
      api(method, path, tokenA, f.a.id, f.a.location);
    const { body: customer } = await local("post", "/api/v1/customers")
      .send({ customer: person })
      .expect(201);
    const id = customer.id;
    const remove = () =>
      local("post", `/api/v1/customers/${id}/delete`).send({ version: "1" });
    const { owner } = f;
    const [appointment] = await owner.query(
      `INSERT INTO appointment (tenant_id,location_id,customer_id,contact_name,contact_phone,scheduled_at,reason,status,created_at,created_by)
       VALUES ($1,$2,$3,'Test','555',now(),'Test','scheduled',now(),$4) RETURNING id`,
      [f.a.id, f.a.otherLocation, id, f.a.actor],
    );
    await remove().expect(409);
    await owner.query(
      "UPDATE appointment SET status='canceled',updated_at=now(),updated_by=$1 WHERE id=$2",
      [f.a.actor, appointment.id],
    );
    const [vehicle] = await owner.query(
      `INSERT INTO vehicle (tenant_id,plate,normalized_plate,status,created_at,created_by)
       VALUES ($1,'TRASH-C','TRASH-C','inactive',now(),$2) RETURNING id`,
      [f.a.id, f.a.actor],
    );
    const [link] = await owner.query(
      `INSERT INTO vehicle_customer (tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by)
       VALUES ($1,$2,$3,now()-interval '1 day',now(),$4) RETURNING id`,
      [f.a.id, vehicle.id, id, f.a.actor],
    );
    await remove().expect(409);
    await owner.startTransaction();
    let visit: { id: string };
    try {
      [visit] = await owner.query(
        `INSERT INTO service_visit (tenant_id,location_id,customer_id,vehicle_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by)
         VALUES ($1,$2,$3,$4,'Ada Lovelace','TRASH-C',1,'Test','open',now(),$5) RETURNING id`,
        [f.a.id, f.a.otherLocation, id, vehicle.id, f.a.actor],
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
    await owner.query(
      "UPDATE vehicle_customer SET valid_to=now(),updated_at=now(),updated_by=$1 WHERE id=$2",
      [f.a.actor, link.id],
    );
    await remove().expect(409);
    await owner.query(
      "UPDATE service_visit SET status='canceled',cancellation_reason='Test',updated_at=now(),updated_by=$1 WHERE id=$2",
      [f.a.actor, visit.id],
    );
    await remove().expect(200, { id, version: "2" });
    const [history] = await owner.query(
      "SELECT customer_id, customer_name_snapshot, status FROM service_visit WHERE id=$1",
      [visit.id],
    );
    expect(history).toEqual({
      customer_id: id,
      customer_name_snapshot: "Ada Lovelace",
      status: "canceled",
    });
    const [association] = await owner.query(
      "SELECT customer_id, valid_to FROM vehicle_customer WHERE id=$1",
      [link.id],
    );
    expect(association).toEqual({
      customer_id: id,
      valid_to: expect.any(Date),
    });
  });
  it("keeps duplicate organizations separate and swaps primary contacts atomically", async () => {
    const body = {
      customer: {
        kind: "organization",
        organizationName: "Example Company",
        status: "active",
      },
      primaryContact: { fullName: "First", phone: "555", isPrimary: true },
    };
    const first = await api(
      "post",
      "/api/v1/customers",
      tokenA,
      f.a.id,
      f.a.location,
    )
      .send(body)
      .expect(201);
    const second = await api(
      "post",
      "/api/v1/customers",
      tokenA,
      f.a.id,
      f.a.location,
    )
      .send(body)
      .expect(201);
    expect(first.body.id).not.toBe(second.body.id);
    const suggestions = await api(
      "get",
      "/api/v1/customers/suggestions?search=555",
      tokenA,
      f.a.id,
      f.a.location,
    ).expect(200);
    expect(suggestions.body.items.map((x: { id: string }) => x.id)).toEqual(
      expect.arrayContaining([first.body.id, second.body.id]),
    );
    const contact = await api(
      "post",
      `/api/v1/customers/${first.body.id}/contacts`,
      tokenA,
      f.a.id,
      f.a.location,
    )
      .send({ fullName: "Second", phone: "666", isPrimary: true })
      .expect(201);
    const detail = await api(
      "get",
      `/api/v1/customers/${first.body.id}`,
      tokenA,
      f.a.id,
      f.a.location,
    ).expect(200);
    expect(
      detail.body.contacts
        .filter((x: { isPrimary: boolean }) => x.isPrimary)
        .map((x: { id: string }) => x.id),
    ).toEqual([contact.body.id]);
    await api(
      "patch",
      `/api/v1/customers/${first.body.id}/contacts/${contact.body.id}`,
      tokenA,
      f.a.id,
      f.a.location,
    )
      .send({
        version: contact.body.version,
        contact: { fullName: "Second", phone: "666", isPrimary: false },
      })
      .expect(409);
    await api("post", "/api/v1/customers", tokenA, f.a.id, f.b.location)
      .send(body)
      .expect(403);
    await f.owner.query(
      "UPDATE customer SET deleted_at=now(),deleted_by=$1,updated_at=now(),updated_by=$1 WHERE id=$2",
      [f.system, second.body.id],
    );
    await api(
      "get",
      `/api/v1/customers/${second.body.id}`,
      tokenA,
      f.a.id,
      f.a.location,
    ).expect(404);
    const afterDelete = await api(
      "get",
      "/api/v1/customers/suggestions?search=555",
      tokenA,
      f.a.id,
      f.a.location,
    ).expect(200);
    expect(
      afterDelete.body.items.map((x: { id: string }) => x.id),
    ).not.toContain(second.body.id);
  });
});
