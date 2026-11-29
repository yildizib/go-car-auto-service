import {
  BadRequestException,
  Body,
  CallHandler,
  ConflictException,
  Controller,
  ExecutionContext,
  Get,
  Headers,
  Inject,
  Injectable,
  NestInterceptor,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
  UseInterceptors,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiProperty,
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { IsInt, IsString, Max, MaxLength, Min } from "class-validator";
import { Response } from "express";
import {
  SupportSessionInputError,
  SupportSessionsService,
  SupportSummaryUnavailable,
} from "../../../application/support-sessions/service";
import {
  SupportSessionConflict,
  SupportSessionUnauthorized,
} from "../../../ports/support-sessions";
import { ErrorResponse } from "../contracts/responses";

export const SUPPORT_SESSIONS = Symbol("SUPPORT_SESSIONS");

class OpenSupportSession {
  @ApiProperty({ type: String, pattern: "^[1-9][0-9]*$" })
  @IsString()
  tenantId!: string;

  @ApiProperty({ minLength: 1, maxLength: 1000 })
  @IsString()
  @MaxLength(1000)
  reason!: string;

  @ApiProperty({ minimum: 1, maximum: 60, type: "integer" })
  @IsInt()
  @Min(1)
  @Max(60)
  durationMinutes!: number;
}
class SupportSessionResponse {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ type: String }) tenantId!: string;
  @ApiProperty() reason!: string;
  @ApiProperty({ format: "date-time" }) createdAt!: string;
  @ApiProperty({ format: "date-time" }) expiresAt!: string;
  @ApiProperty({ format: "date-time", type: String, nullable: true })
  endedAt!: string | null;
}
class SupportSessionsResponse {
  @ApiProperty({ type: [SupportSessionResponse] })
  items!: SupportSessionResponse[];
}
class TenantSummaryResponse {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() status!: string;
  @ApiProperty() defaultLocale!: string;
}

@Injectable()
class NoStoreInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    context
      .switchToHttp()
      .getResponse<Response>()
      .setHeader("Cache-Control", "no-store");
    return next.handle();
  }
}

function access(header: string | undefined, response: Response) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header ?? "")?.[1];
  if (!token) throw new UnauthorizedException("Invalid session");
  const requestId = response.getHeader("x-request-id");
  if (typeof requestId !== "string")
    throw new Error("Request correlation unavailable");
  return { token, requestId };
}
async function map<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof SupportSessionInputError)
      throw new BadRequestException("Invalid input");
    if (error instanceof SupportSessionUnauthorized)
      throw new UnauthorizedException("Invalid session");
    if (error instanceof SupportSessionConflict)
      throw new ConflictException("Support session unavailable");
    if (error instanceof SupportSummaryUnavailable)
      throw new ServiceUnavailableException("Support read unavailable");
    throw error;
  }
}

@ApiTags("platform support sessions")
@ApiHeader({
  name: "Authorization",
  required: true,
  description: "Platform access bearer token",
})
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@UseInterceptors(NoStoreInterceptor)
@Controller("platform/support-sessions")
export class SupportSessionsController {
  constructor(
    @Inject(SUPPORT_SESSIONS) private readonly service: SupportSessionsService,
  ) {}

  @Get()
  @ApiQuery({ name: "tenantId", required: false, type: String })
  @ApiQuery({ name: "limit", required: false })
  @ApiQuery({ name: "offset", required: false })
  @ApiOkResponse({ type: SupportSessionsResponse })
  async list(
    @Headers("authorization") auth: string | undefined,
    @Res({ passthrough: true }) response: Response,
    @Query("tenantId") tenantId?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return {
      items: await map(() =>
        this.service.list(access(auth, response), tenantId, limit, offset),
      ),
    };
  }

  @Post()
  @ApiCreatedResponse({ type: SupportSessionResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  open(
    @Headers("authorization") auth: string | undefined,
    @Res({ passthrough: true }) response: Response,
    @Body() body: OpenSupportSession,
  ) {
    return map(() => this.service.open(access(auth, response), body));
  }

  @Post(":id/end")
  @ApiCreatedResponse({ type: SupportSessionResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  async end(
    @Headers("authorization") auth: string | undefined,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
  ) {
    const result = await map(() =>
      this.service.end(access(auth, response), id),
    );
    if (!result) throw new NotFoundException("Support session unavailable");
    return result;
  }

  @Get(":id/summary")
  @ApiOkResponse({ type: TenantSummaryResponse })
  @ApiServiceUnavailableResponse({
    type: ErrorResponse,
    description: "Read denied or unavailable, including audit failure",
  })
  summary(
    @Headers("authorization") auth: string | undefined,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
  ) {
    return map(() => this.service.summary(access(auth, response), id));
  }
}
