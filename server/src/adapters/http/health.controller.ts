import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  ApiOkResponse,
  ApiInternalServerErrorResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
} from "@nestjs/swagger";
import { ErrorResponse, HealthResponse } from "./contracts/responses";
import { CheckReadiness } from "../../application/check-readiness";
@ApiTags("health")
@Controller("health")
export class HealthController {
  constructor(
    @Inject(CheckReadiness) private readonly readiness: CheckReadiness,
  ) {}
  @Get("live")
  @ApiOkResponse({
    type: HealthResponse,
    headers: { "X-Request-Id": { schema: { type: "string", format: "uuid" } } },
  })
  @ApiInternalServerErrorResponse({
    type: ErrorResponse,
    headers: { "X-Request-Id": { schema: { type: "string", format: "uuid" } } },
  })
  live() {
    return { status: "ok" };
  }
  @Get("ready")
  @ApiOkResponse({
    type: HealthResponse,
    headers: { "X-Request-Id": { schema: { type: "string", format: "uuid" } } },
  })
  @ApiServiceUnavailableResponse({
    type: ErrorResponse,
    headers: { "X-Request-Id": { schema: { type: "string", format: "uuid" } } },
  })
  @ApiInternalServerErrorResponse({
    type: ErrorResponse,
    headers: { "X-Request-Id": { schema: { type: "string", format: "uuid" } } },
  })
  async ready() {
    if (!(await this.readiness.execute()))
      throw new ServiceUnavailableException("Database unavailable");
    return { status: "ok" };
  }
}
