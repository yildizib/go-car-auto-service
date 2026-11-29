import "reflect-metadata";
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { configureApp } from "../src/app";
import { SupportSessionsModule } from "../src/adapters/http/support-sessions/module";
import { SupportSessionsService } from "../src/application/support-sessions/service";
import { newSessionToken } from "../src/domain/staff-auth/password";
import { SupportReadPort } from "../src/ports/support-read";
import {
  SupportSessionConflict,
  SupportSessionUnauthorized,
  SupportSessionsPort,
} from "../src/ports/support-sessions";

describe("support session HTTP module", () => {
  const token = newSessionToken();
  const record = {
    id: "1",
    tenantId: "2",
    reason: "Help",
    createdAt: "2026-01-01T00:00:00.000Z",
    expiresAt: "2026-01-01T00:15:00.000Z",
    endedAt: null,
  };
  const summary = {
    id: "2",
    name: "Garage",
    status: "active",
    defaultLocale: "en",
  };
  let app: INestApplication;
  let sessions: SupportSessionsPort;
  let reads: SupportReadPort;
  beforeEach(async () => {
    sessions = {
      list: jest.fn().mockResolvedValue([record]),
      open: jest.fn().mockResolvedValue(record),
      end: jest
        .fn()
        .mockResolvedValue({ ...record, endedAt: "2026-01-01T00:01:00.000Z" }),
    };
    reads = { readTenantSummary: jest.fn().mockResolvedValue(summary) };
    const module = await Test.createTestingModule({
      imports: [
        SupportSessionsModule.register(
          new SupportSessionsService(sessions, reads),
        ),
      ],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, "127.0.0.1");
  });
  afterEach(async () => {
    await app.close();
  });
  function api(method: "get" | "post", path: string) {
    const agent = request(app.getHttpServer());
    return agent[method](`/api/v1/platform/support-sessions${path}`).set(
      "Authorization",
      `Bearer ${token}`,
    );
  }
  it("exposes list, open, end and audited summary with no-store and OpenAPI", async () => {
    await api("get", "?tenantId=2&limit=10&offset=5")
      .expect("Cache-Control", "no-store")
      .expect(200, { items: [record] });
    expect(sessions.list).toHaveBeenCalledWith(
      expect.objectContaining({ token, requestId: expect.any(String) }),
      { tenantId: "2", limit: 10, offset: 5 },
    );
    await api("post", "")
      .send({ tenantId: "2", reason: "Help", durationMinutes: 15 })
      .expect("Cache-Control", "no-store")
      .expect(201, record);
    await api("post", "/1/end").expect("Cache-Control", "no-store").expect(201);
    const result = await api("get", "/1/summary")
      .expect("Cache-Control", "no-store")
      .expect(200, summary);
    expect(reads.readTenantSummary).toHaveBeenCalledWith({
      accessToken: token,
      supportSessionId: "1",
      requestId: result.headers["x-request-id"],
    });
    const spec = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    expect(
      spec.body.paths["/api/v1/platform/support-sessions"].get,
    ).toBeDefined();
    expect(
      spec.body.paths["/api/v1/platform/support-sessions"].post,
    ).toBeDefined();
    expect(
      spec.body.paths["/api/v1/platform/support-sessions/{id}/end"].post,
    ).toBeDefined();
    expect(
      spec.body.paths["/api/v1/platform/support-sessions/{id}/summary"].get
        .responses["503"],
    ).toBeDefined();
  });
  it("rejects invalid inputs, missing or revoked credentials, conflicts and unavailable reads", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/platform/support-sessions")
      .expect("Cache-Control", "no-store")
      .expect(401);
    await api("get", "?limit=101")
      .expect("Cache-Control", "no-store")
      .expect(400);
    await api("get", "/0/summary").expect(400);
    for (const body of [
      { tenantId: "2", reason: " ", durationMinutes: 1 },
      { tenantId: "2", reason: "Help", durationMinutes: 61 },
      { tenantId: "2", reason: "Help", durationMinutes: "1" },
      { tenantId: "2", reason: "Help", durationMinutes: 1, actorId: "1" },
    ])
      await api("post", "")
        .send(body)
        .expect("Cache-Control", "no-store")
        .expect(400);
    jest
      .mocked(sessions.list)
      .mockRejectedValueOnce(new SupportSessionUnauthorized("private"));
    await api("get", "").expect(401);
    jest
      .mocked(sessions.open)
      .mockRejectedValueOnce(new SupportSessionConflict("private"));
    await api("post", "")
      .send({ tenantId: "2", reason: "Help", durationMinutes: 1 })
      .expect(409);
    jest.mocked(sessions.end).mockResolvedValueOnce(null);
    await api("post", "/1/end").expect(404);
    jest
      .mocked(reads.readTenantSummary)
      .mockRejectedValueOnce(new Error("sensitive audit error"));
    const denied = await api("get", "/1/summary")
      .expect("Cache-Control", "no-store")
      .expect(503);
    expect(JSON.stringify(denied.body)).not.toContain("sensitive");
  });
});
