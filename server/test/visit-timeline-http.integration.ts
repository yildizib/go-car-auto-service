import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { configureApp } from "../src/app";
import { VisitTimelineModule } from "../src/adapters/http/visit-timeline/module";
import { VisitTimelineService } from "../src/application/visit-timeline/service";
import { VisitFailure } from "../src/application/visit/service";

describe("visit timeline HTTP contract", () => {
  let app: INestApplication;
  const list = jest.fn().mockResolvedValue({ items: [] });
  const detail = jest.fn().mockResolvedValue({
    requestId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    events: [],
  });
  const token = "A".repeat(43);
  const path = "/api/v1/visits/9/timeline";
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        VisitTimelineModule.register({
          listWithCursor: list,
          detail,
        } as unknown as VisitTimelineService),
      ],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(() => jest.clearAllMocks());
  const get = (url: string) =>
    request(app.getHttpServer())
      .get(url)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Tenant-Id", "1")
      .set("X-Location-Id", "2");

  it("passes active context and filters and marks responses no-store", async () => {
    const response = await get(
      `${path}?from=2026-01-01T00%3A00%3A00Z&limit=2`,
    ).expect(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(list).toHaveBeenCalledWith(
      {
        token,
        tenant: "1",
        location: "2",
        request: response.headers["x-request-id"],
      },
      "9",
      { from: "2026-01-01T00:00:00.000Z", to: undefined, limit: 2 },
      undefined,
    );
    await get(`${path}/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa`).expect(200);
    expect(detail).toHaveBeenCalled();
  });
  it("rejects invalid filters and propagates access failures", async () => {
    await request(app.getHttpServer()).get(path).expect(401);
    await get(`${path}?unknown=1`).expect(400);
    await get(`${path}?limit=0`).expect(400);
    list.mockRejectedValueOnce(new VisitFailure("forbidden"));
    await get(path).expect(403);
    list.mockRejectedValueOnce(new VisitFailure("not_found"));
    await get(path).expect(404);
  });
  it("publishes list and detail in OpenAPI", async () => {
    const spec = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    expect(
      spec.body.paths["/api/v1/visits/{visitId}/timeline"].get,
    ).toBeDefined();
    expect(
      spec.body.paths["/api/v1/visits/{visitId}/timeline/{requestId}"].get,
    ).toBeDefined();
    const operation = spec.body.paths["/api/v1/visits/{visitId}/timeline"].get;
    const names = operation.parameters.map((p: { name: string }) => p.name);
    expect(names).toContain("cursor");
    expect(names).not.toContain("offset");
    expect(operation.responses["200"].description).toContain("history.read");
    expect(operation.responses["200"].description).toContain("visit.read");
    expect(
      spec.body.paths["/api/v1/visits/{visitId}/timeline/{requestId}"].get
        .responses["200"].description,
    ).toContain("history.read");
  });
});
