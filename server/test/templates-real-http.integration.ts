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
import { TemplateModule } from "../src/adapters/http/templates/module";
import { TemplateService } from "../src/application/templates/service";
import { ScopedTemplates } from "../src/adapters/persistence/templates/scoped-templates";
import { configureApp } from "../src/app";

describe("real authenticated template HTTP flow", () => {
  let f: TwoTenantFixture,
    app: INestApplication,
    staff: DataSource,
    tenant: DataSource,
    token: string;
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
    const module = await Test.createTestingModule({
      imports: [
        TemplateModule.register(
          new TemplateService(
            new ScopedTemplates(context, {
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
    if (f) {
      if (roleCreated) {
        await f.owner.query(`DROP OWNED BY ${role}`);
        await f.owner.query(`DROP ROLE ${role}`);
      }
      await f.cleanup();
    }
  });
  it("creates, edits, publishes and reads with server audit time and stale-version conflicts", async () => {
    const selected = (r: request.Test) =>
      r
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Id", f.a.id)
        .set("X-Location-Id", f.a.location);
    const draft = {
      code: "HTTP",
      title: { tr: "Bakım", en: "Service", es: "Servicio" },
      suggestAtKm: 5000,
      items: [{ tr: "Fren", en: "Brake", es: "Freno" }],
    };
    const created = await selected(
      request(app.getHttpServer()).post("/api/v1/templates"),
    )
      .send(draft)
      .expect(201);
    const id = created.body.revision.id as string;
    const edited = await selected(
      request(app.getHttpServer()).patch(`/api/v1/templates/revisions/${id}`),
    )
      .send({
        title: draft.title,
        suggestAtKm: 5000,
        items: draft.items,
        version: created.body.revision.version,
      })
      .expect(200);
    await selected(
      request(app.getHttpServer()).post(
        `/api/v1/templates/revisions/${id}/publish`,
      ),
    )
      .send({ version: created.body.revision.version })
      .expect(409);
    await selected(
      request(app.getHttpServer()).post(
        `/api/v1/templates/revisions/${id}/publish`,
      ),
    )
      .send({ version: edited.body.version })
      .expect(200);
    const detail = await selected(
      request(app.getHttpServer()).get(`/api/v1/templates/revisions/${id}`),
    ).expect(200);
    expect(detail.body.revision.status).toBe("published");
    expect(detail.body.publishedAt).toMatch(/Z$/);
    expect(detail.body.items[0]).toMatchObject({
      labelTr: "Fren",
      labelEn: "Brake",
      labelEs: "Freno",
    });
    const choices = await selected(
      request(app.getHttpServer()).get(
        "/api/v1/templates/published?limit=1&offset=0&mileageKm=6000",
      ),
    ).expect(200);
    expect(choices.body.items[0]).toMatchObject({ id, suggested: true });
    await selected(
      request(app.getHttpServer()).get(`/api/v1/templates/published/${id}`),
    ).expect(200);
    const next = await selected(
      request(app.getHttpServer()).post(
        `/api/v1/templates/${created.body.template.id}/revisions`,
      ),
    )
      .send({
        title: draft.title,
        suggestAtKm: 5000,
        items: draft.items,
        version: created.body.template.version,
      })
      .expect(201);
    const page = await selected(
      request(app.getHttpServer()).get(
        `/api/v1/templates/${created.body.template.id}/revisions?limit=1&offset=0`,
      ),
    ).expect(200);
    expect(page.body.items).toHaveLength(1);
    expect(page.body.items[0].id).toBe(next.body.id);
    await selected(
      request(app.getHttpServer()).get(
        `/api/v1/templates/published/${next.body.id}`,
      ),
    ).expect(404);
    await selected(
      request(app.getHttpServer()).post(
        `/api/v1/templates/revisions/${next.body.id}/delete`,
      ),
    )
      .send({ version: next.body.version })
      .expect(200);
    await selected(
      request(app.getHttpServer()).get(
        `/api/v1/templates/revisions/${next.body.id}`,
      ),
    ).expect(404);
    await selected(
      request(app.getHttpServer()).post(
        `/api/v1/templates/revisions/${id}/delete`,
      ),
    )
      .send({ version: detail.body.revision.version })
      .expect(409);
    await request(app.getHttpServer())
      .get("/api/v1/templates")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Tenant-Id", f.b.id)
      .set("X-Location-Id", f.b.location)
      .expect(403);
  });
});
