import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { configureApp } from "../src/app";
import { OperationsController } from "../src/adapters/http/operations/controller";
import {
  OperationFailure,
  OperationService,
} from "../src/application/operations/service";
import { OperationPort } from "../src/ports/operations";

describe("operation HTTP adapter", () => {
  let app: INestApplication;
  const port = {
    list: jest.fn(),
    detail: jest.fn(),
    create: jest.fn(),
    createFree: jest.fn(),
    update: jest.fn(),
    updateItem: jest.fn(),
  };
  const selected = (r: request.Test) =>
    r
      .set("Authorization", `Bearer ${"A".repeat(43)}`)
      .set("X-Tenant-Id", "1")
      .set("X-Location-Id", "2");
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [OperationsController],
      providers: [
        {
          provide: OperationService,
          useValue: new OperationService(port as unknown as OperationPort),
        },
      ],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });
  beforeEach(() => jest.resetAllMocks());
  afterAll(async () => app.close());

  it("requires authentication, valid identifiers and strict write bodies", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/visits/3/operations")
      .expect(401);
    await selected(
      request(app.getHttpServer()).post("/api/v1/visits/3/operations"),
    )
      .send({ revisionId: "01" })
      .expect(400);
    await selected(
      request(app.getHttpServer()).post("/api/v1/visits/3/operations"),
    )
      .send({ revisionId: "4", actorId: "9" })
      .expect(400);
    await selected(
      request(app.getHttpServer()).patch(
        "/api/v1/visits/3/operations/5/items/6",
      ),
    )
      .send({ operationVersion: "1", version: "1", status: "not_applicable" })
      .expect(400);
    expect(port.create).not.toHaveBeenCalled();
    expect(port.updateItem).not.toHaveBeenCalled();
  });
  it("passes selected context and both versions and returns server records", async () => {
    port.create.mockResolvedValue({ operation: { id: "5" }, items: [] });
    const created = await selected(
      request(app.getHttpServer()).post("/api/v1/visits/3/operations"),
    )
      .send({ revisionId: "4", note: " note " })
      .expect(201);
    expect(created.body.operation.id).toBe("5");
    expect(port.create).toHaveBeenCalledWith(
      expect.objectContaining({
        tenant: "1",
        location: "2",
        token: "A".repeat(43),
        request: expect.any(String),
      }),
      "3",
      "4",
      { note: "note" },
    );
    port.updateItem.mockResolvedValue({
      operation: { version: "3" },
      items: [],
    });
    const response = await selected(
      request(app.getHttpServer()).patch(
        "/api/v1/visits/3/operations/5/items/6",
      ),
    )
      .send({
        operationVersion: "2",
        version: "1",
        status: "not_applicable",
        notApplicableReason: " reason ",
      })
      .expect(200);
    expect(response.body.operation.version).toBe("3");
    expect(port.updateItem).toHaveBeenCalledWith(
      expect.anything(),
      "3",
      "5",
      "2",
      "6",
      "1",
      { status: "not_applicable", notApplicableReason: "reason" },
    );
  });
  it("preserves application authorization, missing and stale failures", async () => {
    for (const [kind, code] of [
      ["forbidden", 403],
      ["not_found", 404],
      ["conflict", 409],
    ] as const) {
      port.detail.mockRejectedValueOnce(new OperationFailure(kind));
      await selected(
        request(app.getHttpServer()).get("/api/v1/visits/3/operations/5"),
      ).expect(code);
    }
  });

  it("rejects incompatible fields and invalid free text without routing a write", async () => {
    const collection = "/api/v1/visits/3/operations";
    for (const body of [
      { kind: "maintenance", revisionId: "4" },
      { revisionId: "4", title: "Repair" },
      { kind: "free", revisionId: "4", title: "Repair", note: "Done" },
      { kind: "free", title: "Repair" },
      { kind: "free", title: "Repair", note: null },
      { kind: "free", title: " ", note: "Done" },
      { kind: "free", title: "Repair", note: " \t " },
      { kind: "free", title: "t".repeat(121), note: "Done" },
    ]) {
      await selected(request(app.getHttpServer()).post(collection))
        .send(body)
        .expect(400);
    }
    for (const body of [
      { version: "1", kind: "free", title: "Repair", note: "Done" },
      { version: "1", title: "Repair" },
      { version: "1", title: "Repair", note: "n".repeat(5001) },
    ]) {
      await selected(request(app.getHttpServer()).patch(`${collection}/5`))
        .send(body)
        .expect(400);
    }
    expect(port.create).not.toHaveBeenCalled();
    expect(port.createFree).not.toHaveBeenCalled();
    expect(port.update).not.toHaveBeenCalled();
  });

  it("documents both strict write shapes and the shared responses", async () => {
    const { body } = await request(app.getHttpServer())
      .get("/api/v1/openapi.json")
      .expect(200);
    const collection = "/api/v1/visits/{visitId}/operations";
    const post = body.paths[collection].post;
    const patch = body.paths[`${collection}/{operationId}`].patch;
    expect(post.requestBody.content["application/json"].schema.oneOf).toEqual([
      expect.objectContaining({
        required: ["revisionId"],
        additionalProperties: false,
      }),
      expect.objectContaining({
        required: ["kind", "title", "note"],
        additionalProperties: false,
        properties: expect.objectContaining({
          kind: { type: "string", enum: ["free"] },
        }),
      }),
    ]);
    expect(patch.requestBody.content["application/json"].schema.oneOf).toEqual([
      expect.objectContaining({
        required: ["version"],
        additionalProperties: false,
      }),
      expect.objectContaining({
        required: ["version", "title", "note"],
        additionalProperties: false,
        properties: {
          version: expect.any(Object),
          title: expect.objectContaining({
            description: expect.stringContaining("120"),
          }),
          note: expect.objectContaining({
            description: expect.stringContaining("5000"),
            nullable: true,
          }),
        },
      }),
    ]);
    expect(post.responses["201"].content["application/json"].schema).toEqual(
      patch.responses["200"].content["application/json"].schema,
    );
    expect(patch.responses["409"]).toBeDefined();
    expect(
      body.components.schemas.OperationResponse.properties.kind.enum,
    ).toEqual(["maintenance", "free"]);
    expect(
      body.paths[
        "/api/v1/visits/{visitId}/operations/{operationId}/items/{itemId}"
      ].patch.responses["409"],
    ).toBeDefined();
    const parts = `${collection}/{operationId}/parts`;
    expect(body.paths[parts].post.responses["201"]).toBeDefined();
    expect(body.paths[parts].get.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "limit", in: "query" }),
      ]),
    );
    expect(
      body.paths[`${parts}/{partId}`].patch.responses["409"],
    ).toBeDefined();
    expect(
      body.paths[`${parts}/{partId}/void`].post.responses["200"],
    ).toBeDefined();
  });
});
