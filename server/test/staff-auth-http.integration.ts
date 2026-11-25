import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { configureApp } from "../src/app";
import {
  StaffAuthFailure,
  StaffAuthService,
} from "../src/application/staff-auth/service";
import { StaffAuthModule } from "../src/adapters/http/staff-auth/module";

describe("staff session HTTP and OpenAPI contract", () => {
  let app: INestApplication;
  const token = "A".repeat(43);
  const refreshToken = "B".repeat(43);
  const session = {
    accessToken: token,
    refreshToken,
    mustChangePassword: true,
    userId: "9007199254740993",
  };
  const auth = {
    signIn: jest.fn().mockResolvedValue(session),
    refresh: jest.fn().mockResolvedValue(session),
    changePassword: jest.fn().mockResolvedValue({
      ...session,
      mustChangePassword: false,
    }),
    current: jest.fn().mockResolvedValue({
      mustChangePassword: true,
      userId: session.userId,
    }),
    signOut: jest.fn().mockResolvedValue(undefined),
    recordRejectedSignIn: jest.fn().mockResolvedValue(undefined),
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [StaffAuthModule.register(auth as unknown as StaffAuthService)],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(() => jest.clearAllMocks());

  it("validates sign-in input and never lets the client set audit actor or time", async () => {
    const invalid = await request(app.getHttpServer())
      .post("/api/v1/staff/sessions/sign-in")
      .send({ loginName: "staff", password: "Password123!", actorId: "1" });
    expect(invalid.status).toBe(400);
    expect(auth.recordRejectedSignIn).toHaveBeenCalledWith(
      invalid.headers["x-request-id"],
    );
    expect(auth.signIn).not.toHaveBeenCalled();
    const response = await request(app.getHttpServer())
      .post("/api/v1/staff/sessions/sign-in")
      .send({ loginName: "staff", password: "Password123!" })
      .expect(200);
    expect(response.body).toEqual(session);
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(auth.signIn).toHaveBeenCalledWith(
      "staff",
      "Password123!",
      response.headers["x-request-id"],
    );
  });

  it("requires access bearer for current, change and sign-out", async () => {
    for (const [method, route] of [
      ["get", "current"],
      ["post", "password"],
      ["post", "sign-out"],
    ] as const) {
      const operation = request(app.getHttpServer())[method](
        `/api/v1/staff/sessions/${route}`,
      );
      await operation
        .send(
          route === "password" ? { newPassword: "Password123!" } : undefined,
        )
        .expect(401);
    }
    await request(app.getHttpServer())
      .get("/api/v1/staff/sessions/current")
      .set("authorization", `Bearer ${token}`)
      .expect(200, {
        userId: session.userId,
        mustChangePassword: true,
      });
    expect(auth.current).toHaveBeenCalledWith(token, false);
    await request(app.getHttpServer())
      .post("/api/v1/staff/sessions/password")
      .set("authorization", `Bearer ${token}`)
      .send({ newPassword: "NewPassword123!" })
      .expect(200);
    await request(app.getHttpServer())
      .post("/api/v1/staff/sessions/sign-out")
      .set("authorization", `Bearer ${token}`)
      .expect(200, { signedOut: true });
  });

  it("maps auth failures without echoing credentials or tokens", async () => {
    auth.signIn.mockRejectedValueOnce(new StaffAuthFailure("invalid"));
    const response = await request(app.getHttpServer())
      .post("/api/v1/staff/sessions/sign-in")
      .send({ loginName: "unknown", password: "SecretPassword123!" })
      .expect(401);
    expect(JSON.stringify(response.body)).not.toContain("SecretPassword123!");
    expect(response.body.requestId).toBe(response.headers["x-request-id"]);
    auth.signIn.mockRejectedValueOnce(new StaffAuthFailure("expired"));
    await request(app.getHttpServer())
      .post("/api/v1/staff/sessions/sign-in")
      .send({ loginName: "staff", password: "Password123!" })
      .expect(403);
  });

  it("publishes the implemented method, auth and error contracts", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    const paths = response.body.paths;
    for (const route of ["sign-in", "refresh", "password", "sign-out"])
      expect(paths[`/api/v1/staff/sessions/${route}`].post).toBeDefined();
    expect(paths["/api/v1/staff/sessions/current"].get).toBeDefined();
    expect(response.body.components.securitySchemes.staffAccess).toMatchObject({
      type: "http",
      scheme: "bearer",
    });
    expect(paths["/api/v1/staff/sessions/current"].get.security).toEqual([
      { staffAccess: [] },
    ]);
    expect(
      paths["/api/v1/staff/sessions/sign-in"].post.responses["401"],
    ).toBeDefined();
  });
});
