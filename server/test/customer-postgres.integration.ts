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
