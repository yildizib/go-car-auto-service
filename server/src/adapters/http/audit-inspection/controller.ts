import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Query,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { Response } from "express";
import {
  AuditForbidden,
  AuditInputError,
  AuditInspectionService,
  AuditNotFound,
} from "../../../application/audit-inspection/service";
import { StaffAuthFailure } from "../../../application/staff-auth/service";
import {
  StaffContextInputError,
  StaffContextUnavailable,
} from "../../../application/staff-context/service";
import { decimalId } from "../contracts/scalars";
import { ErrorResponse } from "../contracts/responses";

class AuditEventResponse {
  @ApiProperty() id!: string;
  @ApiProperty({ nullable: true }) locationId!: string | null;
  @ApiProperty({ nullable: true }) visitId!: string | null;
  @ApiProperty({ nullable: true }) supportSessionId!: string | null;
  @ApiProperty() action!: string;
  @ApiProperty() subjectType!: string;
  @ApiProperty() subjectId!: string;
  @ApiProperty({ type: Object, nullable: true }) beforeData!: unknown;
  @ApiProperty({ type: Object, nullable: true }) afterData!: unknown;
  @ApiProperty({ nullable: true }) reason!: string | null;
  @ApiProperty() actorName!: string;
  @ApiProperty() actorId!: string;
  @ApiProperty() requestId!: string;
  @ApiProperty({ format: "date-time", example: "2026-01-02T00:00:00.123456Z" })
  createdAt!: string;
}
class AuditListResponse {
  @ApiProperty({ type: [AuditEventResponse] }) items!: AuditEventResponse[];
}
function selection(
  auth: string | undefined,
  tenant: string,
  location: string,
  res: Response,
) {
  res.setHeader("Cache-Control", "no-store");
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(auth ?? "");
  if (!match) throw new UnauthorizedException();
  const requestId = res.getHeader("x-request-id");
  if (typeof requestId !== "string") throw new Error("Missing request ID");
  return {
    token: match[1],
    tenant: decimalId(tenant),
    location: decimalId(location),
    requestId,
  };
}
async function map<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (
      error instanceof AuditInputError ||
      error instanceof StaffContextInputError
    )
      throw new BadRequestException();
    if (
      error instanceof AuditForbidden ||
      error instanceof StaffContextUnavailable
    )
      throw new ForbiddenException();
    if (error instanceof AuditNotFound) throw new NotFoundException();
    if (error instanceof StaffAuthFailure) {
      if (error.kind === "change_required" || error.kind === "expired")
        throw new ForbiddenException();
      throw new UnauthorizedException();
    }
    throw error;
  }
}
@ApiTags("audit inspection")
@ApiBearerAuth("staffAccess")
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiHeader({ name: "X-Tenant-Id", required: true })
@ApiHeader({ name: "X-Location-Id", required: true })
@Controller("audit")
export class AuditInspectionController {
  constructor(
    @Inject(AuditInspectionService)
    private readonly service: AuditInspectionService,
  ) {}
  @Get()
  @ApiOperation({
    summary: "List tenant audit events",
    description:
      "Requires audit.read. Times are inclusive from and exclusive to; results are ordered by time and ID descending. Offset pages can shift when new events arrive between requests.",
  })
  @ApiOkResponse({ type: AuditListResponse })
  @ApiQuery({ name: "actorId", required: false })
  @ApiQuery({ name: "from", required: false })
  @ApiQuery({ name: "to", required: false })
  @ApiQuery({ name: "locationId", required: false })
  @ApiQuery({ name: "subjectType", required: false })
  @ApiQuery({ name: "subjectId", required: false })
  @ApiQuery({ name: "action", required: false })
  @ApiQuery({ name: "reason", required: false })
  @ApiQuery({
    name: "before",
    required: false,
    description:
      "Case-sensitive substring of a top-level string value in status, name, or display_name; nested and other fields are not searched.",
  })
  @ApiQuery({
    name: "after",
    required: false,
    description:
      "Case-sensitive substring of a top-level string value in status, name, or display_name; nested and other fields are not searched.",
  })
  @ApiQuery({ name: "requestId", required: false })
  @ApiQuery({ name: "limit", required: false })
  @ApiQuery({ name: "offset", required: false })
  list(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Query() query: Record<string, unknown>,
  ) {
    const selected = selection(auth, tenant, location, res);
    return map(() => this.service.list(selected, query));
  }
  @Get(":id")
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiOperation({
    summary: "Read a tenant audit event",
    description: "Requires audit.read.",
  })
  @ApiOkResponse({ type: AuditEventResponse })
  detail(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
  ) {
    const selected = selection(auth, tenant, location, res);
    return map(() => this.service.detail(selected, id));
  }
}
