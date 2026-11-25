import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
  Inject,
} from "@nestjs/common";
import { Request, Response } from "express";
import { StaffAuthService } from "../../../application/staff-auth/service";
import { STAFF_AUTH_SERVICE } from "./tokens";

// DTO validation runs before the controller, so record its rejected sign-in here.
@Catch(BadRequestException)
export class StaffSignInFilter implements ExceptionFilter {
  constructor(
    @Inject(STAFF_AUTH_SERVICE) private readonly auth: StaffAuthService,
  ) {}
  async catch(_error: BadRequestException, host: ArgumentsHost): Promise<void> {
    const response = host.switchToHttp().getResponse<Response>();
    const request = host.switchToHttp().getRequest<Request>();
    const id = response.getHeader("x-request-id");
    try {
      if (typeof id !== "string") throw new Error("Missing request ID");
      await this.auth.recordRejectedSignIn(id);
      response.status(400).json({
        statusCode: 400,
        message: "Invalid sign-in request",
        requestId: id,
        path: request.path,
      });
    } catch {
      response.status(503).json({
        statusCode: 503,
        message: "Service unavailable",
        requestId: id,
        path: request.path,
      });
    }
  }
}
