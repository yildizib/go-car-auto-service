import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { Response } from "express";
import { Test } from "@nestjs/testing";
import { ValidationPipe } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import request from "supertest";
import { PlatformTenantsController } from "../src/adapters/http/platform-tenants/controller";
import {
  PlatformTenantConflict,
  PlatformTenantInputError,
  PlatformTenantsService,
} from "../src/application/platform-tenants/service";
import { newSessionToken } from "../src/domain/staff-auth/password";
import { PlatformTenantsPort } from "../src/ports/platform-tenants";
import { PlatformTenantsModule } from "../src/adapters/http/platform-tenants/module";

const response = {
  getHeader: () => "d76e3e0b-2d58-4df6-bd21-8faeecddba02",
} as unknown as Response;
const auth = `Bearer ${newSessionToken()}`;
const tenant = {
  id: "1",
  name: "Garage",
  status: "active",
  defaultLocale: "en",
};
function setup() {
  const store: PlatformTenantsPort = {
    list: jest.fn().mockResolvedValue([tenant]),
    detail: jest.fn().mockResolvedValue(tenant),
    create: jest.fn().mockResolvedValue(tenant),
  };
  return {
    store,
    controller: new PlatformTenantsController(
      new PlatformTenantsService(store),
    ),
  };
}
it("requires bearer and returns list and detail", async () => {
  const { controller } = setup();
  await expect(controller.list(undefined, response)).rejects.toThrow(
    UnauthorizedException,
  );
  expect(await controller.list(auth, response)).toEqual({ items: [tenant] });
  expect(await controller.detail(auth, response, "1")).toEqual(tenant);
});
it("maps validation, missing tenant and conflict without disclosing identities", async () => {
  const { controller, store } = setup();
  jest.mocked(store.list).mockRejectedValue(new PlatformTenantInputError());
  await expect(controller.list(auth, response)).rejects.toThrow(
    BadRequestException,
  );
  jest.mocked(store.detail).mockResolvedValue(null);
  await expect(controller.detail(auth, response, "1")).rejects.toThrow(
    NotFoundException,
  );
  jest.mocked(store.create).mockRejectedValue(new PlatformTenantConflict());
  await expect(
    controller.create(auth, response, {
      name: "Garage",
      defaultLocale: "en",
      locationName: "Main",
      adminLogin: "admin",
      adminName: "Admin",
    }),
  ).rejects.toThrow(ConflictException);
});

it("exposes the unregistered module's HTTP and OpenAPI contract", async () => {
  const store: PlatformTenantsPort = {
    list: jest.fn().mockResolvedValue([tenant]),
    detail: jest.fn().mockResolvedValue(tenant),
    create: jest.fn().mockResolvedValue(tenant),
  };
  const module = await Test.createTestingModule({
    imports: [
      PlatformTenantsModule.register(new PlatformTenantsService(store)),
    ],
  }).compile();
  const app = module.createNestApplication();
  app.use((_req: unknown, res: Response, next: () => void) => {
    res.setHeader("x-request-id", "d76e3e0b-2d58-4df6-bd21-8faeecddba02");
    next();
  });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }),
  );
  await app.init();
  try {
    await request(app.getHttpServer()).get("/platform/tenants").expect(401);
    await request(app.getHttpServer())
      .get("/platform/tenants")
      .set("Authorization", auth)
      .expect("Cache-Control", "no-store")
      .expect(200, { items: [tenant] });
    await request(app.getHttpServer())
      .get("/platform/tenants/0")
      .set("Authorization", auth)
      .expect(400);
    await request(app.getHttpServer())
      .get("/platform/tenants?limit=25&offset=1000001")
      .set("Authorization", auth)
      .expect(400);
    await request(app.getHttpServer())
      .get("/platform/tenants?limit=25&offset=25")
      .set("Authorization", auth)
      .expect(200);
    expect(store.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ token: auth.slice(7) }),
      25,
      25,
    );
    await request(app.getHttpServer())
      .post("/platform/tenants")
      .set("Authorization", auth)
      .send({ name: "Bad" })
      .expect(400);
    const created = await request(app.getHttpServer())
      .post("/platform/tenants")
      .set("Authorization", auth)
      .send({
        name: "Garage",
        defaultLocale: "en",
        locationName: "Main",
        adminLogin: "admin",
        adminName: "Admin",
      })
      .expect(201);
    expect(created.body.tenant).toEqual(tenant);
    expect(created.body.temporaryPassword).toHaveLength(43);
    await request(app.getHttpServer())
      .post("/platform/tenants")
      .set("Authorization", auth)
      .send({
        name: "Garage",
        defaultLocale: "en",
        locationName: "Main",
        adminLogin: "admin",
        adminName: "Admin",
        actorId: "1",
      })
      .expect(400);
    jest.mocked(store.detail).mockResolvedValueOnce(null);
    await request(app.getHttpServer())
      .get("/platform/tenants/1")
      .set("Authorization", auth)
      .expect(404);
    jest
      .mocked(store.create)
      .mockRejectedValueOnce(new PlatformTenantConflict());
    await request(app.getHttpServer())
      .post("/platform/tenants")
      .set("Authorization", auth)
      .send({
        name: "Garage",
        defaultLocale: "en",
        locationName: "Main",
        adminLogin: "admin",
        adminName: "Admin",
      })
      .expect(409);
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    );
    expect(document.paths["/platform/tenants"]?.get).toBeDefined();
    expect(document.paths["/platform/tenants"]?.post).toBeDefined();
    expect(document.paths["/platform/tenants/{id}"]?.get).toBeDefined();
  } finally {
    await app.close();
  }
});
