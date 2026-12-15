import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { configureApp } from "../src/app";
import { TenantAdministrationModule } from "../src/adapters/http/tenant-administration/module";
import {
  TenantAdministrationConflict,
  TenantAdministrationForbidden,
  TenantAdministrationNotFound,
  TenantAdministrationService,
} from "../src/application/tenant-administration/service";
import { TenantAdministrationPort } from "../src/ports/tenant-administration";

describe("tenant administration HTTP contract", () => {
  let app: INestApplication;
  const role = {
    id: "3",
    name: "Technician",
    status: "active" as const,
    version: "1",
    protectedAdmin: false,
  };
  const location = {
    id: "4",
    name: "North",
    status: "active" as const,
    version: "1",
  };
  const settings = {
    id: "1",
    name: "Garage",
    status: "active",
    version: "1",
    defaultLocale: "en" as const,
  };
  const port: jest.Mocked<TenantAdministrationPort> = {
    effectivePermissions: jest.fn(),
    permissionCatalog: jest.fn(),
    roles: jest.fn(),
    role: jest.fn(),
    rolePermissions: jest.fn(),
    createRole: jest.fn(),
    updateRole: jest.fn(),
    setRolePermission: jest.fn(),
    locations: jest.fn(),
    location: jest.fn(),
    createLocation: jest.fn(),
    updateLocation: jest.fn(),
    settings: jest.fn(),
    updateSettings: jest.fn(),
    deleteRole: jest.fn(),
    deletedRoles: jest.fn(),
    deletedRole: jest.fn(),
    restoreRole: jest.fn(),
  };
  const base = "/api/v1/staff/administration";
  const auth = {
    Authorization: `Bearer ${"A".repeat(43)}`,
    "X-Tenant-Id": "1",
    "X-Location-Id": "2",
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        TenantAdministrationModule.register(
          new TenantAdministrationService(port),
        ),
      ],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    // Keep one loopback listener for the suite instead of reopening an
    // ephemeral port for every Supertest request.
    await app.listen(0, "127.0.0.1");
  });
  afterAll(async () => app.close());
  beforeEach(() => {
    jest.resetAllMocks();
    port.effectivePermissions.mockResolvedValue(["role.manage"]);
    port.permissionCatalog.mockResolvedValue(["role.manage"]);
    port.roles.mockResolvedValue([role]);
    port.role.mockResolvedValue(role);
    port.rolePermissions.mockResolvedValue(["role.manage"]);
    port.createRole.mockResolvedValue(role);
    port.updateRole.mockResolvedValue(role);
    port.setRolePermission.mockResolvedValue(undefined);
    port.locations.mockResolvedValue([location]);
    port.location.mockResolvedValue(location);
    port.createLocation.mockResolvedValue(location);
    port.updateLocation.mockResolvedValue(location);
    port.settings.mockResolvedValue(settings);
    port.updateSettings.mockResolvedValue(settings);
  });

  it("dispatches all administration reads with the selected context", async () => {
    const server = request(app.getHttpServer());
    for (const [path, result] of [
      ["/access", { items: ["role.manage"] }],
      ["/roles", { items: [role] }],
      ["/roles/catalog", { items: ["role.manage"] }],
      ["/roles/3", role],
      ["/roles/3/permissions", { items: ["role.manage"] }],
      ["/locations", { items: [location] }],
      ["/locations/4", location],
      ["/settings", settings],
    ] as const) {
      await server
        .get(base + path)
        .set(auth)
        .expect("Cache-Control", "no-store")
        .expect(200, result);
    }
    expect(port.roles).toHaveBeenCalledWith(
      expect.objectContaining({
        token: "A".repeat(43),
        tenantId: "1",
        locationId: "2",
        requestId: expect.any(String),
      }),
    );
    expect(port.role).toHaveBeenCalledWith(expect.any(Object), "3");
  });

  it("dispatches versioned role, grant, location and settings mutations", async () => {
    const server = request(app.getHttpServer());
    await server
      .post(base + "/roles")
      .set(auth)
      .send({ name: role.name })
      .expect(200, role);
    await server
      .patch(base + "/roles/3")
      .set(auth)
      .send({ name: role.name, status: "active", version: "1" })
      .expect(200, role);
    await server
      .put(base + "/roles/3/permissions/role.manage")
      .set(auth)
      .send({ granted: true, version: "1" })
      .expect(200, { updated: true });
    await server
      .post(base + "/locations")
      .set(auth)
      .send({ name: location.name })
      .expect(200, location);
    await server
      .patch(base + "/locations/4")
      .set(auth)
      .send({ name: location.name, status: "active", version: "1" })
      .expect(200, location);
    await server
      .patch(base + "/settings")
      .set(auth)
      .send({ name: settings.name, defaultLocale: "en", version: "1" })
      .expect(200, settings);
    expect(port.setRolePermission).toHaveBeenCalledWith(
      expect.any(Object),
      "3",
      "1",
      "role.manage",
      true,
    );
    expect(port.updateSettings).toHaveBeenCalledWith(
      expect.any(Object),
      "1",
      "Garage",
      "en",
    );
  });

  it("rejects unauthenticated reads and invalid mutation input", async () => {
    const server = request(app.getHttpServer());
    await server.get(base + "/roles").expect(401);
    await server
      .get(base + "/roles/01")
      .set(auth)
      .expect(400);
    await server
      .post(base + "/locations")
      .set(auth)
      .send({ name: " ", createdBy: "1" })
      .expect(400);
    await server
      .put(base + "/roles/3/permissions/unknown")
      .set(auth)
      .send({ granted: true, version: "1" })
      .expect(400);
    await server
      .patch(base + "/settings")
      .set(auth)
      .send({ name: "Garage", defaultLocale: "fr", version: "1" })
      .expect(400);
    await server
      .patch(base + "/settings")
      .set(auth)
      .send({
        name: "Garage",
        defaultLocale: "en",
        version: "1",
        status: "inactive",
      })
      .expect(400);
    expect(port.createLocation).not.toHaveBeenCalled();
    expect(port.setRolePermission).not.toHaveBeenCalled();
    expect(port.updateSettings).not.toHaveBeenCalled();
  });

  it("maps application failures to the documented statuses", async () => {
    const server = request(app.getHttpServer());
    port.role.mockRejectedValueOnce(new TenantAdministrationForbidden());
    await server
      .get(base + "/roles/3")
      .set(auth)
      .expect(403);
    port.role.mockRejectedValueOnce(new TenantAdministrationNotFound());
    await server
      .get(base + "/roles/3")
      .set(auth)
      .expect(404);
    port.updateSettings.mockRejectedValueOnce(
      new TenantAdministrationConflict(),
    );
    await server
      .patch(base + "/settings")
      .set(auth)
      .send({ name: "Garage", defaultLocale: "en", version: "1" })
      .expect(409);
  });

  it("documents all administration operations in OpenAPI", async () => {
    const result = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    for (const [path, method] of [
      ["/access", "get"],
      ["/roles", "get"],
      ["/roles", "post"],
      ["/roles/catalog", "get"],
      ["/roles/{id}", "get"],
      ["/roles/{id}", "patch"],
      ["/roles/{id}/permissions", "get"],
      ["/roles/{id}/permissions/{key}", "put"],
      ["/locations", "get"],
      ["/locations", "post"],
      ["/locations/{id}", "get"],
      ["/locations/{id}", "patch"],
      ["/settings", "get"],
      ["/settings", "patch"],
    ]) {
      expect(
        result.body.paths[base + path][method].responses["200"].content[
          "application/json"
        ].schema,
      ).toBeDefined();
    }
  });
});
