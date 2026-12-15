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
    token: string,
    readerToken: string,
    foreignToken: string;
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
      "UPDATE app_user SET password_hash=$1,updated_at=now(),updated_by=$2 WHERE login_name IN ('fixture-A','reader-A','fixture-B')",
      [await hashPassword("ExamplePassword123!"), f.system],
    );
    token = (
      await auth.signIn("fixture-A", "ExamplePassword123!", randomUUID())
    ).accessToken;
    readerToken = (
      await auth.signIn("reader-A", "ExamplePassword123!", randomUUID())
    ).accessToken;
    await context.resolve(readerToken, f.a.id, f.a.location);
    foreignToken = (
      await auth.signIn("fixture-B", "ExamplePassword123!", randomUUID())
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
    const publishedDetail = await selected(
      request(app.getHttpServer()).get(`/api/v1/templates/published/${id}`),
    ).expect(200);
    const deniedDeletion = await selected(
      request(app.getHttpServer()).post(
        `/api/v1/templates/revisions/${id}/delete`,
      ),
    )
      .send({ version: detail.body.revision.version })
      .expect(409);
    await selected(
      request(app.getHttpServer()).get(`/api/v1/templates/published/${id}`),
    ).expect(200, publishedDetail.body);
    expect(
      await f.owner.query("SELECT id FROM audit_event WHERE request_id=$1", [
        deniedDeletion.headers["x-request-id"],
      ]),
    ).toEqual([]);
    await request(app.getHttpServer())
      .get("/api/v1/templates")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Tenant-Id", f.b.id)
      .set("X-Location-Id", f.b.location)
      .expect(403);
  });

  describe("template routes with a valid unprivileged session", () => {
    const base = "/api/v1/templates";
    const revision = {
      title: { tr: "Bakım", en: "Service", es: "Servicio" },
      items: [{ tr: "Fren", en: "Brake", es: "Freno" }],
    };
    type Target = "template" | "draft" | "published";
    const cases: {
      method: "get" | "patch" | "post";
      path: string;
      body?: Record<string, unknown>;
      versionOf?: Target;
    }[] = [
      { method: "get", path: "/published" },
      { method: "get", path: "/published/:published" },
      { method: "get", path: "/revisions/:draft" },
      { method: "get", path: "/:template/revisions" },
      {
        method: "patch",
        path: "/revisions/:draft",
        versionOf: "draft",
        body: revision,
      },
      { method: "post", path: "", body: { ...revision, code: "GE401-DENIED" } },
      { method: "post", path: "/revisions/:draft/delete", versionOf: "draft" },
      { method: "post", path: "/revisions/:draft/publish", versionOf: "draft" },
      {
        method: "post",
        path: "/:template/revisions",
        versionOf: "template",
        body: revision,
      },
    ];
    let targets: Record<Target, { id: string; version: string }>;
    const selected = (call: request.Test, accessToken: string) =>
      call
        .set("Authorization", `Bearer ${accessToken}`)
        .set("X-Tenant-Id", f.a.id)
        .set("X-Location-Id", f.a.location);

    beforeAll(async () => {
      const server = request(app.getHttpServer());
      const { body: draft } = await selected(server.post(base), token)
        .send({ ...revision, code: "GE401-DRAFT" })
        .expect(201);
      const { body: template } = await selected(server.post(base), token)
        .send({ ...revision, code: "GE401-PUBLISHED" })
        .expect(201);
      const { body: published } = await selected(
        server.post(`${base}/revisions/${template.revision.id}/publish`),
        token,
      )
        .send({ version: template.revision.version })
        .expect(200);
      targets = {
        draft: draft.revision,
        template: template.template,
        published,
      };
    });

    it.each(cases)(
      "denies $method /api/v1/templates$path",
      async ({ method, path, body, versionOf }) => {
        const endpoint = path
          .replaceAll(":template", targets.template.id)
          .replaceAll(":draft", targets.draft.id)
          .replaceAll(":published", targets.published.id);
        const server = request(app.getHttpServer());
        const call = selected(
          server[method](`${base}${endpoint}`),
          readerToken,
        );
        if (body || versionOf) {
          call.send({
            ...body,
            ...(versionOf && { version: targets[versionOf].version }),
          });
        }
        await call.expect(403);
      },
    );
  });

  it("restores only authorized deleted drafts without replacing an active revision", async () => {
    const http = request(app.getHttpServer());
    const selected = (
      r: request.Test,
      bearer = token,
      tenant = f.a.id,
      location = f.a.location,
    ) =>
      r
        .set("Authorization", `Bearer ${bearer}`)
        .set("X-Tenant-Id", tenant)
        .set("X-Location-Id", location);
    const grant = (key: string) =>
      f.owner.query(
        "INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [f.a.id, f.a.customRole, key, f.system],
      );
    const labels = { tr: "Bakım", en: "Service", es: "Servicio" };
    const { body: created } = await selected(http.post("/api/v1/templates"))
      .send({ code: "TRASH", title: labels, items: [labels] })
      .expect(201);
    const id = created.revision.id as string;
    const templateId = created.template.id as string;
    const normal = `/api/v1/templates/revisions/${id}`;
    const list = "/api/v1/trash/template-revisions";
    const detail = `${list}/${id}`;
    const restore = `${detail}/restore`;
    const { body: original } = await selected(http.get(normal)).expect(200);

    await http.get(list).expect(401);
    await http.get(detail).expect(401);
    await http.post(restore).send({ version: "2" }).expect(401);
    await selected(http.get(detail)).expect(404);
    await selected(http.post(restore)).send({ version: "1" }).expect(409);
    await selected(http.post(`${normal}/delete`))
      .send({ version: "1" })
      .expect(200);
    await selected(http.get(list), readerToken).expect(403);
    await grant("template.manage");
    await selected(http.get(list), readerToken).expect(403);
    await grant("trash.read");
    const { body: deleted } = await selected(
      http.get(detail),
      readerToken,
    ).expect(200);
    expect(deleted).toMatchObject({
      id,
      templateId,
      status: "draft",
      version: "2",
      revisionNo: created.revision.revisionNo,
      deletedAt: expect.stringMatching(/Z$/),
      deletedBy: f.a.actor,
    });
    const page = await selected(http.get(list), readerToken).expect(200);
    expect(page.body.items).toContainEqual(deleted);
    await selected(http.get(`${list}?limit=0`)).expect(400);
    await selected(http.get(`${list}/01`)).expect(400);
    await selected(http.get(detail), token, f.a.id, f.a.otherLocation).expect(
      403,
    );
    await selected(http.get(list), foreignToken, f.b.id, f.b.location).expect(
      200,
      { items: [] },
    );
    await selected(http.get(detail), foreignToken, f.b.id, f.b.location).expect(
      404,
    );
    await selected(http.post(restore), foreignToken, f.b.id, f.b.location)
      .send({ version: "2" })
      .expect(404);
    await selected(http.post(restore), readerToken)
      .send({ version: "2" })
      .expect(403);
    await grant("trash.restore");
    await selected(http.post(restore), readerToken)
      .send({ version: 2 })
      .expect(400);
    await selected(http.post(restore), readerToken)
      .send({ version: "1" })
      .expect(409);

    // A pre-existing live row can occupy the number of a deleted revision.
    const [replacement] = await f.owner.query(
      `INSERT INTO template_revision
       (tenant_id,template_id,revision_no,title_tr,title_en,title_es,status,created_at,created_by)
       VALUES ($1,$2,$3,'Test','Test','Test','draft',now(),$4) RETURNING id`,
      [f.a.id, templateId, created.revision.revisionNo, f.system],
    );
    const conflict = await selected(http.post(restore), readerToken)
      .send({ version: "2" })
      .expect(409);
    expect(conflict.body.message).toBe("Revision number is already active");
    await selected(http.get(detail)).expect(200, deleted);
    await selected(
      http.post(`/api/v1/templates/revisions/${replacement.id}/delete`),
    )
      .send({ version: "1" })
      .expect(200);

    await f.owner.query(
      "UPDATE checklist_template SET deleted_at=now(),deleted_by=$1,updated_at=now(),updated_by=$1 WHERE id=$2",
      [f.system, templateId],
    );
    const unavailable = await selected(http.post(restore), readerToken)
      .send({ version: "2" })
      .expect(409);
    expect(unavailable.body.message).toBe("The template is no longer active");
    await selected(http.get(detail)).expect(200, deleted);
    expect(
      await f.owner.query(
        "SELECT id FROM audit_event WHERE request_id IN ($1,$2)",
        [conflict.headers["x-request-id"], unavailable.headers["x-request-id"]],
      ),
    ).toEqual([]);
    await f.owner.query(
      "UPDATE checklist_template SET deleted_at=NULL,deleted_by=NULL,updated_at=now(),updated_by=$1 WHERE id=$2",
      [f.system, templateId],
    );

    const responses = await Promise.all(
      [1, 2].map(() =>
        selected(http.post(restore), readerToken).send({ version: "2" }),
      ),
    );
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    const success = responses.find(({ status }) => status === 200)!;
    expect(success.body).toMatchObject({
      id,
      templateId,
      status: "draft",
      version: "3",
      revisionNo: created.revision.revisionNo,
      deletedAt: null,
      deletedBy: null,
      updatedBy: f.a.readerActor,
    });
    await selected(http.get(detail)).expect(404);
    const restored = await selected(http.get(normal)).expect(200);
    expect(restored.body.items).toEqual(original.items);
    const events = await f.owner.query(
      `SELECT created_by, request_id, before_data, after_data FROM audit_event
       WHERE tenant_id=$1 AND subject_type='template_revision' AND subject_id=$2 AND action='restore'`,
      [f.a.id, id],
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      created_by: f.a.readerActor,
      request_id: success.headers["x-request-id"],
      before_data: { deleted_at: expect.any(String) },
      after_data: { deleted_at: null, deleted_by: null },
    });
    await selected(http.post(`${normal}/publish`))
      .send({ version: "3" })
      .expect(200);
    await selected(http.get(detail)).expect(404);
    await selected(http.post(restore)).send({ version: "4" }).expect(409);
    const { body: spec } = await http.get("/api/v1/openapi.json").expect(200);
    expect(spec.paths[list].get.responses["200"].content).toBeDefined();
    expect(spec.paths[`${list}/{id}`].get.responses["404"]).toBeDefined();
    expect(
      spec.paths[`${list}/{id}/restore`].post.responses["409"],
    ).toBeDefined();
  });
});
