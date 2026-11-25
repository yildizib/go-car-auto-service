import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from "@nestjs/common";
import { CheckReadiness } from "../../application/check-readiness";
@Controller("health")
export class HealthController {
  constructor(
    @Inject(CheckReadiness) private readonly readiness: CheckReadiness,
  ) {}
  @Get("live") live() {
    return { status: "ok" };
  }
  @Get("ready") async ready() {
    if (!(await this.readiness.execute()))
      throw new ServiceUnavailableException("Database unavailable");
    return { status: "ok" };
  }
}
