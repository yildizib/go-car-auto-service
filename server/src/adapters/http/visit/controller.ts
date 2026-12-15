import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import {
  IsDefined,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import { Response } from "express";
import {
  VisitFailure,
  VisitInvalid,
  VisitService,
} from "../../../application/visit/service";
import { StaffAuthFailure } from "../../../application/staff-auth/service";
import {
  StaffContextInputError,
  StaffContextUnavailable,
} from "../../../application/staff-context/service";
import { AppointmentSelection } from "../../../ports/appointment";
import {
  appointmentInstant,
  decimalId,
  pagination,
} from "../contracts/scalars";
import { ErrorResponse } from "../contracts/responses";

class VisitIntakeFields {
  @ApiProperty() @IsString() @MaxLength(5000) complaint!: string;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  odometerKm?: number | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  odometerUnavailableReason?: string | null;
}
class EditVisitDto extends VisitIntakeFields {
  @ApiProperty() @IsString() version!: string;
}
class VisitItem {
  @ApiProperty() id!: string;
  @ApiProperty() version!: string;
  @ApiProperty() locationId!: string;
  @ApiProperty() customerId!: string;
  @ApiProperty() vehicleId!: string;
  @ApiProperty() customerName!: string;
  @ApiProperty() plate!: string;
  @ApiProperty({ enum: ["open", "closed", "canceled"] }) status!: string;
  @ApiProperty({ format: "date-time" }) createdAt!: string;
  @ApiProperty({ format: "date-time", nullable: true, type: String })
  closedAt!: string | null;
}
class LifecycleVersion {
  @ApiProperty({ type: String, pattern: "^[1-9][0-9]*$", maxLength: 19 })
  @IsString()
  version!: string;
}

class CloseVisitDto extends LifecycleVersion {
  @ApiProperty({
    description:
      "Nonblank result summary, up to 5000 code points after trimming",
  })
  @IsString()
  resultSummary!: string;

  @ApiProperty({
    description: "Nonblank pickup name, up to 200 code points after trimming",
  })
  @IsString()
  pickupName!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: "Required if any checklist item is pending",
  })
  @IsOptional()
  @IsString()
  pendingItemsReason?: string | null;
}

class AmendClosedVisitPreviewDto extends LifecycleVersion {
  @ApiProperty({
    description:
      "Corrected result summary, up to 5000 code points after trimming",
  })
  @IsString()
  resultSummary!: string;
}
class AmendClosedVisitDto extends AmendClosedVisitPreviewDto {
  @ApiProperty({
    description:
      "Mandatory amendment reason, up to 5000 code points after trimming",
  })
  @IsString()
  reason!: string;
}
class CancelVisitDto extends LifecycleVersion {
  @ApiProperty({
    description:
      "Nonblank cancellation reason, up to 5000 code points after trimming",
  })
  @IsString()
  reason!: string;
}
class TransferIntakeDto extends VisitIntakeFields {
  @ApiProperty() @IsString() @MaxLength(500) dropOffName!: string;
  @ApiProperty() @IsString() @MaxLength(500) dropOffPhone!: string;
}
class TransferVisitDto extends CloseVisitDto {
  @ApiProperty({ type: String, pattern: "^[1-9][0-9]*$", maxLength: 19 })
  @IsString()
  destinationLocationId!: string;
  @ApiProperty({
    description:
      "Nonblank transfer reason, up to 5000 code points after trimming",
  })
  @IsString()
  reason!: string;
  @ApiProperty({ type: TransferIntakeDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => TransferIntakeDto)
  intake!: TransferIntakeDto;
}

class Handover {
  @ApiProperty() kind!: string;
  @ApiProperty() personName!: string;
  @ApiProperty({ nullable: true, type: String }) personPhone!: string | null;
  @ApiProperty({ format: "date-time" }) createdAt!: string;
}
class VisitDetail extends VisitItem {
  @ApiProperty() locationName!: string;
  @ApiProperty({ type: [String] }) nextVisitIds!: string[];
  @ApiProperty({ nullable: true, type: String }) appointmentId!: string | null;
  @ApiProperty({ nullable: true, type: String }) previousVisitId!:
    | string
    | null;
  @ApiProperty({ nullable: true, type: Number }) odometerKm!: number | null;
  @ApiProperty({ nullable: true, type: String }) odometerUnavailableReason!:
    | string
    | null;
  @ApiProperty() complaint!: string;
  @ApiProperty({ nullable: true, type: String }) resultSummary!: string | null;
  @ApiProperty({ nullable: true, type: String }) pendingItemsReason!:
    | string
    | null;
  @ApiProperty({ nullable: true, type: String }) cancellationReason!:
    | string
    | null;
  @ApiProperty({ nullable: true, type: String }) transferReason!: string | null;
  @ApiProperty({ format: "date-time", nullable: true, type: String })
  updatedAt!: string | null;
  @ApiProperty({ type: [Handover] }) handovers!: Handover[];
}
class VisitTransferResult {
  @ApiProperty({ type: VisitDetail }) source!: VisitDetail;
  @ApiProperty({ type: VisitDetail }) destination!: VisitDetail;
}
class VisitAmendmentPreviewResult {
  @ApiProperty() id!: string;
  @ApiProperty() version!: string;
  @ApiProperty({ type: String, nullable: true }) currentResultSummary!:
    | string
    | null;
  @ApiProperty() proposedResultSummary!: string;
}
class VisitList {
  @ApiProperty({ type: [VisitItem] }) items!: VisitItem[];
}

function selection(
  auth: string,
  tenant: string,
  location: string,
  res: Response,
): AppointmentSelection {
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
      throw new BadRequestException("Invalid visit data");
    if (error instanceof VisitFailure) {
      if (error.kind === "forbidden") throw new ForbiddenException();
      if (error.kind === "not_found") throw new NotFoundException();
      throw new ConflictException();
    }
    if (error instanceof StaffContextUnavailable)
      throw new ForbiddenException("Selection unavailable");
    if (error instanceof StaffAuthFailure) {
      if (error.kind === "expired" || error.kind === "change_required")
        throw new ForbiddenException("Password change required");
      throw new UnauthorizedException("Invalid session");
    }
    throw error;
  }
}
@ApiTags("visits")
@ApiBearerAuth("staffAccess")
@ApiHeader({ name: "X-Tenant-Id", required: true })
@ApiHeader({ name: "X-Location-Id", required: true })
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiNotFoundResponse({ type: ErrorResponse })
@ApiConflictResponse({ type: ErrorResponse })
@Controller("visits")
export class VisitController {
  constructor(@Inject(VisitService) private readonly service: VisitService) {}
  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: VisitList })
  @ApiQuery({ name: "locationId", required: false })
  @ApiQuery({
    name: "status",
    required: false,
    enum: ["open", "closed", "canceled"],
  })
  @ApiQuery({
    name: "from",
    required: false,
    description: "Inclusive offset-bearing opening instant",
  })
  @ApiQuery({
    name: "to",
    required: false,
    description: "Exclusive offset-bearing opening instant",
  })
  @ApiQuery({ name: "limit", required: false })
  @ApiQuery({ name: "offset", required: false })
  list(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Query("locationId") locationId?: string,
    @Query("status") status?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    const s = selection(auth, tenant, location, res);
    const start = from === undefined ? undefined : appointmentInstant(from);
    const end = to === undefined ? undefined : appointmentInstant(to);
    const comparable = (v: string) =>
      v.replace(/\.(\d+)Z$/, (_, f: string) => `.${f.padEnd(6, "0")}Z`);
    if (start && end && comparable(start) >= comparable(end))
      throw new BadRequestException("Invalid date range");
    if (
      status !== undefined &&
      status !== "open" &&
      status !== "closed" &&
      status !== "canceled"
    )
      throw new BadRequestException("Invalid status");
    return mapErrors(async () => ({
      items: await this.service.list(s, {
        ...pagination(limit, offset),
        locationId:
          locationId === undefined ? undefined : decimalId(locationId),
        status,
        from: start,
        to: end,
      }),
    }));
  }
  @Get(":id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: VisitDetail })
  detail(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
  ) {
    return mapErrors(() =>
      this.service.detail(
        selection(auth, tenant, location, res),
        decimalId(id),
      ),
    );
  }
  @Patch(":id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: VisitDetail })
  update(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: EditVisitDto,
  ) {
    return mapErrors(() =>
      this.service.update(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
        {
          complaint: body.complaint,
          odometerKm: body.odometerKm,
          odometerUnavailableReason: body.odometerUnavailableReason,
        },
      ),
    );
  }

  @Post(":id/close")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: VisitDetail,
    description:
      "Requires visit.read and visit.close in the visit's active location. Includes pickup handover.",
  })
  close(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: CloseVisitDto,
  ) {
    return mapErrors(() =>
      this.service.finalize(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
        {
          kind: "close",
          resultSummary: body.resultSummary,
          pickupName: body.pickupName,
          pendingItemsReason: body.pendingItemsReason,
        },
      ),
    );
  }

  @Post(":id/amend/preview")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: VisitAmendmentPreviewResult,
    description:
      "Compares the current and proposed results without changing the visit or writing an audit event. Requires visit.read and visit.amend_closed at the visit's active location.",
  })
  previewAmendClosed(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: AmendClosedVisitPreviewDto,
  ) {
    return mapErrors(() =>
      this.service.previewAmendClosed(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
        body.resultSummary,
      ),
    );
  }
  @Post(":id/amend")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: VisitDetail,
    description:
      "Requires visit.read and visit.amend_closed in the visit's active location. Amends the result summary without changing the original closure.",
  })
  amendClosed(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: AmendClosedVisitDto,
  ) {
    return mapErrors(() =>
      this.service.amendClosed(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
        { resultSummary: body.resultSummary, reason: body.reason },
      ),
    );
  }
  @Post(":id/transfer")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: VisitTransferResult,
    description:
      "Requires visit.read, visit.close at the source and visit.create at an assigned active destination. Writes both visits atomically.",
  })
  transfer(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: TransferVisitDto,
  ) {
    return mapErrors(() =>
      this.service.transfer(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
        {
          ...body,
          destinationLocationId: decimalId(body.destinationLocationId),
        },
      ),
    );
  }
  @Post(":id/cancel")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: VisitDetail,
    description:
      "Requires visit.read and visit.cancel in the visit's active location. Does not create a pickup.",
  })
  cancel(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: CancelVisitDto,
  ) {
    return mapErrors(() =>
      this.service.finalize(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
        { kind: "cancel", reason: body.reason },
      ),
    );
  }
}
