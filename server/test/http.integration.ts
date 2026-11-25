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
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        { provide: CheckReadiness, useValue: { execute: async () => ready } },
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
  it("maps unknown routes", async () => {
    await request(app.getHttpServer()).get("/api/v1/missing").expect(404);
  });
});
