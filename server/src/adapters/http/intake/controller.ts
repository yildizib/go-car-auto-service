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
  Post,
  Query,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  IsDefined,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { Response } from "express";
import {
  IntakeFailure,
  IntakeInvalid,
  IntakeService,
} from "../../../application/intake/service";
import { StaffAuthFailure } from "../../../application/staff-auth/service";
import {
  intakeCaptureDecisions,
  intakeCaptureFields,
  IntakeCaptureInput,
} from "../../../ports/intake";
import {
  StaffContextInputError,
  StaffContextUnavailable,
} from "../../../application/staff-context/service";
import { decimalId } from "../contracts/scalars";
import { ErrorResponse } from "../contracts/responses";

class DropOff {
  @ApiProperty() @IsString() @MaxLength(500) name!: string;
  @ApiProperty() @IsString() @MaxLength(500) phone!: string;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  nationalId?: string | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  email?: string | null;
}
class CreateIntake {
  @ApiProperty() @IsString() customerId!: string;
  @ApiProperty() @IsString() vehicleId!: string;
  @ApiProperty() @IsString() @MaxLength(5000) complaint!: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsInt() odometerKm?:
    | number
    | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  odometerUnavailableReason?: string | null;
  @ApiProperty({ type: DropOff })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => DropOff)
  dropOff!: DropOff;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  appointmentId?: string | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  appointmentVersion?: string | null;
}
class Preview {
  @ApiProperty() appointmentId!: string;
  @ApiProperty() version!: string;
  @ApiProperty() locationId!: string;
  @ApiProperty({ type: String, nullable: true }) customerId!: string | null;
  @ApiProperty({ type: String, nullable: true }) vehicleId!: string | null;
  @ApiProperty() contactName!: string;
  @ApiProperty() contactPhone!: string;
  @ApiProperty() complaint!: string;
  @ApiProperty({ type: String, nullable: true }) plateHint!: string | null;
  @ApiProperty() canConvert!: boolean;
}
class WalkInPreviewQuery {
  @ApiProperty() @IsDefined() @IsString() customerId!: string;
  @ApiProperty() @IsDefined() @IsString() vehicleId!: string;
}
class WalkInPreview {
  @ApiProperty() customerId!: string;
  @ApiProperty() vehicleId!: string;
  @ApiProperty() customerName!: string;
  @ApiProperty() plate!: string;
  @ApiProperty({ type: String, nullable: true }) vin!: string | null;
  @ApiProperty() locationId!: string;
}
class Created {
  @ApiProperty() id!: string;
  @ApiProperty() version!: string;
  @ApiProperty() locationId!: string;
  @ApiProperty() customerId!: string;
  @ApiProperty() vehicleId!: string;
  @ApiProperty({ type: String, nullable: true }) appointmentId!: string | null;
  @ApiProperty({ enum: ["open"] }) status!: string;
  @ApiProperty({ format: "date-time" }) createdAt!: string;
}
class CaptureInput implements IntakeCaptureInput {
  @ApiProperty({ enum: intakeCaptureFields })
  @IsIn(intakeCaptureFields)
  fieldName!: IntakeCaptureInput["fieldName"];
  @ApiProperty({ enum: intakeCaptureDecisions })
  @IsIn(intakeCaptureDecisions)
  decision!: IntakeCaptureInput["decision"];
  @ApiProperty({ maxLength: 500 })
  @IsString()
  @MaxLength(500)
  confirmedValue!: string;
  @ApiPropertyOptional({ nullable: true, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  ocrCandidate?: string | null;
  @ApiPropertyOptional({
    nullable: true,
    description: "Asset from this visit's intake media upload.",
  })
  @IsOptional()
  @IsString()
  assetId?: string | null;
}
class CaptureResponse extends CaptureInput {
  @ApiProperty() id!: string;
  @ApiProperty() visitId!: string;
  @ApiProperty({ format: "date-time" }) createdAt!: string;
  @ApiProperty() createdBy!: string;
}
function selection(
  auth: string,
  tenant: string,
  location: string,
  res: Response,
) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(auth ?? "")?.[1];
  if (!token) throw new UnauthorizedException();
  const request = res.getHeader("x-request-id");
  if (typeof request !== "string") throw new Error("Missing request ID");
  return {
    token,
    tenant: decimalId(tenant),
    location: decimalId(location),
    request,
  };
}
async function map<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (e) {
    if (e instanceof IntakeInvalid || e instanceof StaffContextInputError)
      throw new BadRequestException();
    if (e instanceof IntakeFailure) {
      if (e.kind === "forbidden") throw new ForbiddenException();
      if (e.kind === "not_found") throw new NotFoundException();
      throw new ConflictException();
    }
    if (e instanceof StaffContextUnavailable) throw new ForbiddenException();
    if (e instanceof StaffAuthFailure) {
      if (e.kind === "expired" || e.kind === "change_required")
        throw new ForbiddenException();
      throw new UnauthorizedException();
    }
    throw e;
  }
}
@ApiTags("intake")
@ApiBearerAuth("staffAccess")
@ApiHeader({ name: "X-Tenant-Id", required: true })
@ApiHeader({ name: "X-Location-Id", required: true })
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiNotFoundResponse({ type: ErrorResponse })
@ApiConflictResponse({ type: ErrorResponse })
@Controller("intake")
export class IntakeController {
  constructor(@Inject(IntakeService) private readonly service: IntakeService) {}
  @Get("preview")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: WalkInPreview })
  walkInPreview(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Query() query: WalkInPreviewQuery,
  ) {
    return map(() =>
      this.service.walkInPreview(
        selection(auth, tenant, location, res),
        query.customerId,
        query.vehicleId,
      ),
    );
  }
  @Get("appointments/:id/preview")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: Preview })
  preview(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
  ) {
    return map(() =>
      this.service.preview(selection(auth, tenant, location, res), id),
    );
  }
  @Post()
  @Header("Cache-Control", "no-store")
  @ApiCreatedResponse({ type: Created })
  create(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Body() body: CreateIntake,
  ) {
    return map(() =>
      this.service.create(selection(auth, tenant, location, res), body),
    );
  }
  @Post(":visitId/captures")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: CaptureResponse,
    description:
      "Confirms provenance for an existing intake value. An exact replay by the same actor returns the original confirmation.",
  })
  confirmCapture(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("visitId") visitId: string,
    @Body() body: CaptureInput,
  ) {
    return map(() =>
      this.service.confirmCapture(
        selection(auth, tenant, location, res),
        visitId,
        body,
      ),
    );
  }
}
