import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { configureApp } from "../src/app";
import { CustomerModule } from "../src/adapters/http/customer/module";
import { CustomerRepository } from "../src/adapters/persistence/customer/customer.repository";
import {
  CustomerFailure,
  CustomerService,
} from "../src/application/customer/service";
import { ScopedCustomers } from "../src/adapters/persistence/customer/scoped-customers";
import { StaffContextService } from "../src/application/staff-context/service";
import { ScopedDataSource } from "../src/adapters/persistence/orm/runtime-sources";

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
jest.mock("../src/adapters/persistence/customer/customer.repository");

describe("customer HTTP contract", () => {
  let app: INestApplication;
  const token = "A".repeat(43);
  const valid = {
    kind: "person",
    firstName: "Ada",
    lastName: "Lovelace",
    phone: "123",
    status: "active",
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        CustomerModule.register(
          new CustomerService(
            new ScopedCustomers(
              {} as StaffContextService,
              {} as ScopedDataSource<"tenant">,
            ),
          ),
        ),
      ],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(CustomerRepository.prototype.list).mockResolvedValue([]);
    jest.mocked(CustomerRepository.prototype.create).mockResolvedValue({
      id: "1",
      version: "1",
      ...valid,
      organizationName: null,
      email: null,
    });
  });
  it("rejects unknown actor fields and missing nested customer", async () => {
    for (const body of [{ customer: { ...valid, actorId: "1" } }, {}]) {
      await request(app.getHttpServer())
        .post("/api/v1/customers")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Id", "1")
        .set("X-Location-Id", "2")
        .send(body)
        .expect(400);
    }
    expect(CustomerRepository.prototype.create).not.toHaveBeenCalled();
  });
  it("requires a bearer and canonical selection", async () => {
    await request(app.getHttpServer()).get("/api/v1/customers").expect(401);
    await request(app.getHttpServer())
      .get("/api/v1/customers")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Tenant-Id", "01")
      .set("X-Location-Id", "2")
      .expect(400);
  });
  it("offers non-mutating suggestions and documents response schemas", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/customers/suggestions?search=Ada")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Tenant-Id", "1")
      .set("X-Location-Id", "2")
      .expect(200, { items: [] });
    expect(CustomerRepository.prototype.create).not.toHaveBeenCalled();
    const response = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    expect(
      response.body.paths["/api/v1/customers/suggestions"].get.responses["200"]
        .content["application/json"].schema,
    ).toBeDefined();
  });
  it("maps application failures at the HTTP edge", async () => {
    for (const [kind, status] of [
      ["forbidden", 403],
      ["not_found", 404],
      ["conflict", 409],
    ] as const) {
      jest
        .mocked(CustomerRepository.prototype.detail)
        .mockRejectedValueOnce(new CustomerFailure(kind));
      await request(app.getHttpServer())
        .get("/api/v1/customers/1")
        .set("Authorization", `Bearer ${token}`)
        .set("X-Tenant-Id", "1")
        .set("X-Location-Id", "2")
        .expect(status);
    }
  });
});
