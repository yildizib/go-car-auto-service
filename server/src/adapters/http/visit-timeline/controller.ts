import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Header,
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
  ApiProperty,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { Response } from "express";
import { VisitTimelineService } from "../../../application/visit-timeline/service";
import { VisitFailure, VisitInvalid } from "../../../application/visit/service";
import { StaffAuthFailure } from "../../../application/staff-auth/service";
import {
  StaffContextInputError,
  StaffContextUnavailable,
} from "../../../application/staff-context/service";
import {
  appointmentInstant,
  decimalId,
  pagination,
} from "../contracts/scalars";
import { ErrorResponse } from "../contracts/responses";

class TimelineEventType {
  @ApiProperty() action!: string;
  @ApiProperty() subjectType!: string;
}
class TimelineSummary {
  @ApiProperty({ format: "uuid" }) requestId!: string;
  @ApiProperty({ format: "date-time" }) createdAt!: string;
  @ApiProperty() actorName!: string;
  @ApiProperty() eventCount!: number;
  @ApiProperty({ type: [TimelineEventType] }) eventTypes!: TimelineEventType[];
}
class TimelineList {
  @ApiProperty({ type: [TimelineSummary] }) items!: TimelineSummary[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}
class TimelineEvent {
  @ApiProperty() id!: string;
  @ApiProperty() action!: string;
  @ApiProperty() subjectType!: string;
  @ApiProperty({ format: "date-time" }) createdAt!: string;
  @ApiProperty() actorName!: string;
  @ApiProperty({
    type: Object,
    description: "Allowlisted non-personal values only.",
  })
  before!: Record<string, unknown>;
  @ApiProperty({
    type: Object,
    description: "Allowlisted non-personal values only.",
  })
  after!: Record<string, unknown>;
}
class TimelineDetail {
  @ApiProperty({ format: "uuid" }) requestId!: string;
  @ApiProperty({ format: "date-time" }) createdAt!: string;
  @ApiProperty() actorName!: string;
  @ApiProperty({ type: [TimelineEvent] }) events!: TimelineEvent[];
}

function selection(
  auth: string,
  tenant: string,
  location: string,
  res: Response,
) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(auth ?? "")?.[1];
  if (!token) throw new UnauthorizedException("Invalid session");
  const request = res.getHeader("x-request-id");
  if (typeof request !== "string") throw new Error("Missing server request ID");
  return {
    token,
    tenant: decimalId(tenant),
    location: decimalId(location),
    request,
  };
}
async function mapErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (
      error instanceof VisitInvalid ||
      error instanceof StaffContextInputError
    )
      throw new BadRequestException();
    if (error instanceof VisitFailure) {
      if (error.kind === "forbidden") throw new ForbiddenException();
      if (error.kind === "not_found") throw new NotFoundException();
    }
    if (error instanceof StaffContextUnavailable)
      throw new ForbiddenException();
    if (error instanceof StaffAuthFailure) {
      if (error.kind === "expired" || error.kind === "change_required")
        throw new ForbiddenException();
      throw new UnauthorizedException();
    }
    throw error;
  }
}

@ApiTags("visit timeline")
@ApiBearerAuth("staffAccess")
@ApiHeader({ name: "X-Tenant-Id", required: true })
@ApiHeader({ name: "X-Location-Id", required: true })
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiNotFoundResponse({ type: ErrorResponse })
@Controller("visits/:visitId/timeline")
export class VisitTimelineController {
  constructor(
    @Inject(VisitTimelineService)
    private readonly service: VisitTimelineService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: TimelineList,
    description:
      "Requires visit.read and history.read in a valid active context. Actions are grouped by request ID within this visit; newest first.",
  })
  @ApiQuery({
    name: "from",
    required: false,
    description: "Inclusive action time, with offset",
  })
  @ApiQuery({
    name: "to",
    required: false,
    description: "Exclusive action time, with offset",
  })
  @ApiQuery({ name: "limit", required: false })
  @ApiQuery({
    name: "cursor",
    required: false,
    description: "Opaque continuation bound to visit and date filters.",
  })
  list(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("visitId") visitId: string,
    @Query() query: Record<string, unknown>,
  ) {
    const s = selection(auth, tenant, location, res);
    if (
      Object.keys(query).some(
        (key) => !["from", "to", "limit", "cursor"].includes(key),
      ) ||
      Object.values(query).some((value) => typeof value !== "string")
    )
      throw new BadRequestException();
    const { from, to, limit, cursor } = query as Record<
      string,
      string | undefined
    >;
    const start = from === undefined ? undefined : appointmentInstant(from);
    const end = to === undefined ? undefined : appointmentInstant(to);
    const comparable = (v: string) =>
      v.replace(/\.(\d+)Z$/, (_, f: string) => `.${f.padEnd(6, "0")}Z`);
    if (start && end && comparable(start) >= comparable(end))
      throw new BadRequestException();
    return mapErrors(() =>
      this.service.listWithCursor(
        s,
        decimalId(visitId),
        {
          limit: pagination(limit, undefined).limit,
          from: start,
          to: end,
        },
        cursor,
      ),
    );
  }

  @Get(":requestId")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: TimelineDetail,
    description:
      "Requires visit.read and history.read in a valid active context.",
  })
  detail(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("visitId") visitId: string,
    @Param("requestId") requestId: string,
  ) {
    return mapErrors(() =>
      this.service.detail(
        selection(auth, tenant, location, res),
        decimalId(visitId),
        requestId,
      ),
    );
  }
}
