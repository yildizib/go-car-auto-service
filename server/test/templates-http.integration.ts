import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { configureApp } from "../src/app";
import { TemplateController } from "../src/adapters/http/templates/controller";
import {
  TemplateFailure,
  TemplateService,
} from "../src/application/templates/service";
import { ScopedTemplates } from "../src/adapters/persistence/templates/scoped-templates";
import { StaffContextService } from "../src/application/staff-context/service";
import { ScopedDataSource } from "../src/adapters/persistence/orm/runtime-sources";
import * as repo from "../src/adapters/persistence/templates/template.repository";

jest.mock("../src/adapters/persistence/staff-context/read", () => ({
  withStaffContextRead: jest.fn(
    async (_service, _source, _token, _tenant, _location, _request, work) =>
      work({}),
  ),
}));
jest.mock("../src/adapters/persistence/staff-context/write", () => ({
  withStaffContextWrite: jest.fn(
    async (
      _service,
      _source,
      _token,
      _tenant,
      _location,
      _request,
      _action,
      work,
    ) => work({}),
  ),
}));
jest.mock("../src/adapters/persistence/templates/template.repository");

describe("template HTTP contract", () => {
  let app: INestApplication;
  const auth = `Bearer ${"A".repeat(43)}`;
  const draft = {
    title: { tr: "Bakım", en: "Service", es: "Servicio" },
    suggestAtKm: 5000,
    items: [{ tr: "Fren", en: "Brake", es: "Freno" }],
  };
  const selected = (r: request.Test) =>
    r
      .set("Authorization", auth)
      .set("X-Tenant-Id", "1")
      .set("X-Location-Id", "2");
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [TemplateController],
      providers: [
        {
          provide: TemplateService,
          useValue: new TemplateService(
            new ScopedTemplates(
              {} as StaffContextService,
              {} as ScopedDataSource<"tenant">,
            ),
          ),
        },
      ],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });
  beforeEach(() => jest.clearAllMocks());
  afterAll(async () => app.close());

  it("validates credentials, selection, body and decimal versions", async () => {
    await request(app.getHttpServer()).get("/api/v1/templates").expect(401);
    await request(app.getHttpServer())
      .get("/api/v1/templates")
      .set("Authorization", auth)
      .set("X-Tenant-Id", "01")
      .set("X-Location-Id", "2")
      .expect(400);
    await selected(request(app.getHttpServer()).post("/api/v1/templates"))
      .send({ ...draft, code: "S", actorId: "7" })
      .expect(400);
    await selected(request(app.getHttpServer()).post("/api/v1/templates"))
      .send({ ...draft, title: {}, code: "S" })
      .expect(400);
    await selected(
      request(app.getHttpServer()).post(
        "/api/v1/templates/revisions/3/publish",
      ),
    )
      .send({ version: "01" })
      .expect(400);
  });
  it("routes writes and paginated reads with server-selected context", async () => {
    jest.mocked(repo.createTemplate).mockResolvedValue({
      template: { id: "4" },
      revision: { id: "5" },
    } as never);
    const created = await selected(
      request(app.getHttpServer()).post("/api/v1/templates"),
    )
      .send({ ...draft, code: "S" })
      .expect(201);
    expect(created.body.template.id).toBe("4");
    expect(repo.createTemplate).toHaveBeenCalledWith(
      expect.anything(),
      "1",
      "2",
      "S",
      draft,
    );
    jest.mocked(repo.templateList).mockResolvedValue([]);
    const page = await selected(
      request(app.getHttpServer()).get("/api/v1/templates?limit=2&offset=10"),
    ).expect(200);
    expect(page.headers["cache-control"]).toBe("no-store");
    expect(repo.templateList).toHaveBeenCalledWith(
      expect.anything(),
      "1",
      2,
      10,
    );
    await selected(
      request(app.getHttpServer()).get("/api/v1/templates?offset=01"),
    ).expect(400);
    jest.mocked(repo.revisionList).mockResolvedValue([]);
    await selected(
      request(app.getHttpServer()).get(
        "/api/v1/templates/4/revisions?limit=2&offset=10",
      ),
    ).expect(200);
    expect(repo.revisionList).toHaveBeenCalledWith(
      expect.anything(),
      "1",
      "4",
      2,
      10,
    );
  });
  it("maps application failures at the HTTP edge", async () => {
    for (const [kind, status] of [
      ["forbidden", 403],
      ["not_found", 404],
      ["conflict", 409],
    ] as const) {
      jest
        .mocked(repo.templateList)
        .mockRejectedValueOnce(new TemplateFailure(kind));
      await selected(
        request(app.getHttpServer()).get("/api/v1/templates"),
      ).expect(status);
    }
  });
  it("documents response schemas and relevant errors", async () => {
    const { body } = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    const paths = body.paths;
    expect(
      paths["/api/v1/templates"].get.responses["200"].content[
        "application/json"
      ].schema.$ref,
    ).toBe("#/components/schemas/TemplateListResponse");
    expect(
      paths["/api/v1/templates"].post.responses["201"].content[
        "application/json"
      ].schema.$ref,
    ).toBe("#/components/schemas/CreatedTemplateResponse");
    expect(
      paths["/api/v1/templates/revisions/{id}/publish"].post.responses["409"],
    ).toBeDefined();
    expect(
      body.components.schemas.RevisionDetailResponse.properties.publishedAt
        .nullable,
    ).toBe(true);
  });
});
