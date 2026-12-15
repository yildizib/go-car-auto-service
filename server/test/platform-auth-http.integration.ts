import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import {
  PLATFORM_IP_LIMITER,
  PLATFORM_TRUSTED_PROXIES,
  TrustedPlatformProxies,
  PlatformRateGuard,
} from "../src/adapters/http/platform-auth/platform-rate.guard";
import { configureApp } from "../src/app";
import {
  PLATFORM_AUTH,
  PlatformAuthController,
} from "../src/adapters/http/platform-auth/platform-auth.controller";

describe("platform auth HTTP contract", () => {
  let app: INestApplication;
  const challenge = "a".repeat(43),
    access = "b".repeat(43),
    refresh = "c".repeat(43);
  const limiter = { consume: jest.fn().mockResolvedValue(true) };
  const store = {
    begin: jest.fn().mockResolvedValue(challenge),
    verify: jest.fn().mockResolvedValue({
      accessToken: access,
      refreshToken: refresh,
      accessExpiresAt: "2026-12-01T00:15:00.000Z",
      refreshExpiresAt: "2026-12-01T08:00:00.000Z",
    }),
    refresh: jest.fn().mockResolvedValue(null),
    current: jest.fn().mockResolvedValue(null),
    signOut: jest.fn().mockResolvedValue(false),
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PlatformAuthController],
      providers: [
        { provide: PLATFORM_AUTH, useValue: store },
        {
          provide: PLATFORM_IP_LIMITER,
          useValue: limiter,
        },
        {
          provide: PLATFORM_TRUSTED_PROXIES,
          useValue: new TrustedPlatformProxies(""),
        },
        PlatformRateGuard,
      ],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });
  it("validates password and OTP input and does not cache responses", async () => {
    const start = await request(app.getHttpServer())
      .post("/api/v1/platform/auth/challenge")
      .send({ login: "platform", password: "password" })
      .expect(200);
    expect(start.body.challenge).toBe(challenge);
    expect(start.headers["cache-control"]).toBe("no-store");
    await request(app.getHttpServer())
      .post("/api/v1/platform/auth/challenge")
      .send({ login: "platform", password: "password", actorId: "1" })
      .expect(400);
    await request(app.getHttpServer())
      .post("/api/v1/platform/auth/verify")
      .send({ challenge, code: "abc" })
      .expect(400);
    const verified = await request(app.getHttpServer())
      .post("/api/v1/platform/auth/verify")
      .send({ challenge, code: "123456" })
      .expect(200);
    expect(verified.body.accessToken).toBe(access);
    expect(verified.body.refreshToken).toBe(refresh);
  });
  it("does not accept a missing, malformed or denied bearer as a platform identity", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/platform/auth/me")
      .expect(401);
    await request(app.getHttpServer())
      .get("/api/v1/platform/auth/me")
      .set("Authorization", "Bearer 1")
      .expect(401);
    await request(app.getHttpServer())
      .get("/api/v1/platform/auth/me")
      .set("Authorization", `Bearer ${access}`)
      .expect(401);
    await request(app.getHttpServer())
      .post("/api/v1/platform/auth/refresh")
      .send({ refreshToken: refresh })
      .expect(401);
  });
  it("signs out a valid platform session without caching the response", async () => {
    store.signOut.mockResolvedValueOnce(true);
    await request(app.getHttpServer())
      .post("/api/v1/platform/auth/sign-out")
      .set("Authorization", `Bearer ${access}`)
      .expect("Cache-Control", "no-store")
      .expect(200, { status: "ok" });
  });
  it.each([
    { kind: "missing", authorization: undefined },
    { kind: "malformed", authorization: "Bearer 1" },
    { kind: "denied", authorization: `Bearer ${access}` },
  ])(
    "rejects platform sign-out with a $kind bearer",
    async ({ authorization }) => {
      const signOut = request(app.getHttpServer()).post(
        "/api/v1/platform/auth/sign-out",
      );
      if (authorization !== undefined)
        signOut.set("Authorization", authorization);
      await signOut.expect(401);
    },
  );
  it("documents only platform authentication operations with bearer header", async () => {
    const spec = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    expect(
      spec.body.paths["/api/v1/platform/auth/challenge"].post,
    ).toBeDefined();
    expect(spec.body.paths["/api/v1/platform/auth/verify"].post).toBeDefined();
    expect(spec.body.paths["/api/v1/platform/auth/refresh"].post).toBeDefined();
    for (const route of ["challenge", "verify", "refresh"]) {
      const operation = spec.body.paths[`/api/v1/platform/auth/${route}`].post;
      expect(operation.responses["429"]).toBeDefined();
      expect(operation.responses["503"]).toBeDefined();
    }
    const me = spec.body.paths["/api/v1/platform/auth/me"].get;
    expect(
      me.parameters.some((p: { name: string }) => p.name === "Authorization"),
    ).toBe(true);
    expect(
      spec.body.paths["/api/v1/platform/auth/sign-out"].post,
    ).toBeDefined();
  });
  it("ignores forwarded addresses and fails closed when rate limiting fails", async () => {
    limiter.consume.mockClear();
    await request(app.getHttpServer())
      .post("/api/v1/platform/auth/challenge")
      .set("X-Forwarded-For", "198.51.100.10")
      .send({ login: "p", password: "p" })
      .expect(200);
    await request(app.getHttpServer())
      .post("/api/v1/platform/auth/challenge")
      .set("X-Forwarded-For", "198.51.100.11")
      .send({ login: "p", password: "p" })
      .expect(200);
    expect(limiter.consume.mock.calls[0][0]).toBe(
      limiter.consume.mock.calls[1][0],
    );
    limiter.consume.mockResolvedValueOnce(false);
    await request(app.getHttpServer())
      .post("/api/v1/platform/auth/challenge")
      .send({ login: "p", password: "p" })
      .expect(429);
    limiter.consume.mockRejectedValueOnce(new Error("database unavailable"));
    await request(app.getHttpServer())
      .post("/api/v1/platform/auth/challenge")
      .send({ login: "p", password: "p" })
      .expect(503);
  });
  it("uses individual forwarded client addresses behind a trusted proxy", async () => {
    const module = await Test.createTestingModule({
      controllers: [PlatformAuthController],
      providers: [
        { provide: PLATFORM_AUTH, useValue: store },
        { provide: PLATFORM_IP_LIMITER, useValue: limiter },
        {
          provide: PLATFORM_TRUSTED_PROXIES,
          useValue: new TrustedPlatformProxies("127.0.0.1/32,::1/128"),
        },
        PlatformRateGuard,
      ],
    }).compile();
    const trustedApp = module.createNestApplication();
    configureApp(trustedApp);
    await trustedApp.init();
    try {
      limiter.consume.mockClear();
      for (const address of ["198.51.100.1", "198.51.100.2"]) {
        await request(trustedApp.getHttpServer())
          .post("/api/v1/platform/auth/challenge")
          .set("X-Forwarded-For", address)
          .send({ login: "p", password: "p" })
          .expect(200);
      }
      expect(limiter.consume.mock.calls.map((args) => args[0])).toEqual([
        "198.51.100.1",
        "198.51.100.2",
      ]);
      await request(trustedApp.getHttpServer())
        .post("/api/v1/platform/auth/challenge")
        .set("X-Forwarded-For", "198.51.100.1, 198.51.100.2")
        .send({ login: "p", password: "p" })
        .expect(503);
      expect(limiter.consume).toHaveBeenCalledTimes(2);
    } finally {
      await trustedApp.close();
    }
  });
  it("trusts forwarded addresses only from configured exact peers or CIDRs", () => {
    const proxies = new TrustedPlatformProxies("127.0.0.1/32,2001:db8::/32");
    expect(proxies.source("127.0.0.1", "198.51.100.1")).toBe("198.51.100.1");
    expect(proxies.source("127.0.0.1", "198.51.100.2")).toBe("198.51.100.2");
    expect(proxies.source("2001:db8::1", "198.51.100.3")).toBe("198.51.100.3");
    expect(proxies.source("192.0.2.1", "198.51.100.4")).toBe("192.0.2.1");
    expect(() =>
      proxies.source("127.0.0.1", "198.51.100.1, 198.51.100.2"),
    ).toThrow();
    expect(() => proxies.source("127.0.0.1", "bad")).toThrow();
    expect(() => proxies.source("127.0.0.1", undefined)).toThrow();
    expect(() => new TrustedPlatformProxies("bad/42")).toThrow();
  });
});
