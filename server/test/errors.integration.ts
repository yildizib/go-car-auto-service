import "reflect-metadata";
import {
  Body,
  Controller,
  Get,
  INestApplication,
  Param,
  Post,
  BadRequestException,
  UnauthorizedException,
  ForbiddenException,
  ConflictException,
} from "@nestjs/common";
import { IsString } from "class-validator";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { configureApp } from "../src/app";
class TestDto {
  @IsString() name!: string;
}
@Controller("test-only")
class TestController {
  @Post() validate(@Body() dto: TestDto) {
    return dto;
  }
  @Get(":kind") error(@Param("kind") kind: string) {
    if (kind === "400") throw new BadRequestException("Invalid input");
    if (kind === "401") throw new UnauthorizedException("Unauthorized");
    if (kind === "403") throw new ForbiddenException("Forbidden");
    if (kind === "409") throw new ConflictException("Version conflict");
    throw new Error("private database detail");
  }
}
describe("HTTP error and validation conventions", () => {
  let app: INestApplication;
  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [TestController],
    }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.listen(0, "127.0.0.1");
  });
  afterAll(async () => app.close());
  it("rejects unknown lifecycle fields and invalid DTOs", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/test-only")
      .send({ name: "ok", created_by: "1" })
      .expect(400);
    await request(app.getHttpServer())
      .post("/api/v1/test-only")
      .send({ name: 3 })
      .expect(400);
    await request(app.getHttpServer())
      .post("/api/v1/test-only")
      .send({ name: "ok" })
      .expect(201);
  });
  it("returns correlated sanitized status envelopes", async () => {
    for (const code of [400, 401, 403, 409, 500]) {
      const r = await request(app.getHttpServer())
        .get(`/api/v1/test-only/${code}`)
        .expect(code);
      expect(r.body.statusCode).toBe(code);
      expect(r.body.requestId).toBe(r.headers["x-request-id"]);
      expect(r.body.path).toBe(`/api/v1/test-only/${code}`);
      expect(JSON.stringify(r.body)).not.toContain("private database detail");
    }
  });
});
