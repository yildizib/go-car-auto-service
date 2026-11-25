import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import { Request, Response } from "express";
@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request>();
    const status =
      error instanceof HttpException
        ? error.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    const message =
      status >= 500
        ? "Service unavailable"
        : error instanceof HttpException
          ? error.message
          : "Request failed";
    response.status(status).json({
      statusCode: status,
      message,
      requestId: response.getHeader("x-request-id"),
      path: request.path,
    });
  }
}
