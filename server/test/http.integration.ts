import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { configureApp } from "../src/app";
import { CheckReadiness } from "../src/application/check-readiness";
import { HealthController } from "../src/adapters/http/health.controller";

describe("health HTTP contract", () => {
  let app: INestApplication;
  let ready = true;
  let fail = false;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        {
          provide: CheckReadiness,
          useValue: {
            execute: async () => {
              if (fail) throw new Error("secret");
              return ready;
            },
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });
  it("returns live and ready with a fresh server correlation ID", async () => {
    const a = await request(app.getHttpServer())
      .get("/api/v1/health/live")
      .set("x-request-id", "untrusted")
      .expect(200);
    const b = await request(app.getHttpServer())
      .get("/api/v1/health/ready")
      .expect(200);
    expect(a.body).toEqual({ status: "ok" });
    expect(a.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(a.headers["x-request-id"]).not.toBe(b.headers["x-request-id"]);
  });
  it("sanitizes dependency failure and reports request ID", async () => {
    ready = false;
    const r = await request(app.getHttpServer())
      .get("/api/v1/health/ready")
      .expect(503);
    expect(r.body.message).toBe("Service unavailable");
    expect(r.body.requestId).toBe(r.headers["x-request-id"]);
  });
  it("sanitizes unexpected health errors", async () => {
    fail = true;
    const response = await request(app.getHttpServer())
      .get("/api/v1/health/ready")
      .expect(500);
    expect(response.body.message).toBe("Service unavailable");
    expect(response.body.requestId).toBe(response.headers["x-request-id"]);
    expect(JSON.stringify(response.body)).not.toContain("secret");
    fail = false;
  });
  it("keeps the health contract usable without client version negotiation", async () => {
    const previous = await request(app.getHttpServer())
      .get("/api/v1/health/live")
      .set("User-Agent", "older-client")
      .expect(200);
    const current = await request(app.getHttpServer())
      .get("/api/v1/health/live")
      .set("X-Client-Version", "0.2.0")
      .expect(200);
    expect(previous.body).toEqual(current.body);
  });
  it("generates OpenAPI for actual health operations", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    expect(Object.keys(response.body.paths).sort()).toEqual([
      "/api/v1/health/live",
      "/api/v1/health/ready",
    ]);
    expect(
      response.body.paths["/api/v1/health/ready"].get.responses["503"],
    ).toBeDefined();
    for (const route of ["/api/v1/health/live", "/api/v1/health/ready"]) {
      expect(
        response.body.paths[route].get.responses["500"].content[
          "application/json"
        ].schema.$ref,
      ).toBe("#/components/schemas/ErrorResponse");
    }
    expect(
      response.body.components.schemas.ErrorResponse.properties.requestId
        .format,
    ).toBe("uuid");
    expect(
      response.body.components.schemas.HealthResponse.properties.status.enum,
    ).toEqual(["ok"]);
  });
  it("maps unknown routes", async () => {
    await request(app.getHttpServer()).get("/api/v1/missing").expect(404);
  });
});
