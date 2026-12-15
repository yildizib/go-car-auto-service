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
  ApiCreatedResponse,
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
import { Type } from "class-transformer";
import {
  IsDefined,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { Response } from "express";
import {
  AppointmentFailure,
  AppointmentService,
} from "../../../application/appointment/service";
import { StaffAuthFailure } from "../../../application/staff-auth/service";
import {
  StaffContextInputError,
  StaffContextUnavailable,
} from "../../../application/staff-context/service";
import { AppointmentValidationError } from "../../../domain/appointment/appointment";
import { AppointmentSelection } from "../../../ports/appointment";
import {
  appointmentInstant,
  decimalId,
  pagination,
} from "../contracts/scalars";
import { ErrorResponse } from "../contracts/responses";

export class AppointmentDto {
  @ApiProperty() @IsString() @MaxLength(500) contactName!: string;
  @ApiProperty() @IsString() @MaxLength(500) contactPhone!: string;
  @ApiProperty() @IsString() @MaxLength(5000) reason!: string;
  @ApiProperty({
    format: "date-time",
    description: "ISO 8601 timestamp with seconds and explicit offset",
  })
  @IsString()
  scheduledAt!: string;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  plateHint?: string | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  customerId?: string | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  vehicleId?: string | null;
}
export class CreateAppointmentDto {
  @ApiProperty({ type: AppointmentDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => AppointmentDto)
  appointment!: AppointmentDto;
}
export class UpdateAppointmentDto extends CreateAppointmentDto {
  @ApiProperty() @IsString() version!: string;
}
class AppointmentVersionBody {
  @ApiProperty() @IsString() version!: string;
}
export class CancelAppointmentDto extends AppointmentVersionBody {}
class AppointmentVersionResponse extends AppointmentVersionBody {
  @ApiProperty() id!: string;
}
export class AppointmentResponse extends AppointmentDto {
  @ApiProperty() id!: string;
  @ApiProperty() locationId!: string;
  @ApiProperty() version!: string;
  @ApiProperty({ enum: ["scheduled", "canceled", "converted"] })
  status!: string;
  @ApiProperty({ format: "date-time" }) createdAt!: string;
  @ApiProperty() createdBy!: string;
  @ApiProperty({ format: "date-time", nullable: true, type: String })
  updatedAt!: string | null;
  @ApiProperty({ nullable: true, type: String }) updatedBy!: string | null;
}
export class AppointmentListResponse {
  @ApiProperty({ type: [AppointmentResponse] }) items!: AppointmentResponse[];
}
class TrashedAppointmentResponse extends AppointmentResponse {
  @ApiProperty({ format: "date-time" }) deletedAt!: string;
  @ApiProperty() deletedBy!: string;
}
class TrashedAppointmentListResponse {
  @ApiProperty({ type: [TrashedAppointmentResponse] })
  items!: TrashedAppointmentResponse[];
}
function selection(
  auth: string | undefined,
  tenant: string | undefined,
  location: string | undefined,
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
function input(dto: AppointmentDto) {
  return {
    ...dto,
    scheduledAt: appointmentInstant(dto.scheduledAt),
    customerId: dto.customerId == null ? null : decimalId(dto.customerId),
    vehicleId: dto.vehicleId == null ? null : decimalId(dto.vehicleId),
  };
}
async function mapErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (
      error instanceof AppointmentValidationError ||
      error instanceof StaffContextInputError
    )
      throw new BadRequestException("Invalid appointment data");
    if (error instanceof AppointmentFailure) {
      if (error.kind === "forbidden")
        throw new ForbiddenException(error.message);
      if (error.kind === "not_found")
        throw new NotFoundException(error.message);
      throw new ConflictException(error.message);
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

@ApiTags("appointments")
@ApiBearerAuth("staffAccess")
@ApiHeader({ name: "X-Tenant-Id", required: true })
@ApiHeader({ name: "X-Location-Id", required: true })
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiNotFoundResponse({ type: ErrorResponse })
@ApiConflictResponse({ type: ErrorResponse })
@Controller("appointments")
export class AppointmentController {
  constructor(
    @Inject(AppointmentService) private readonly service: AppointmentService,
  ) {}
  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: AppointmentListResponse })
  @ApiQuery({ name: "locationId", required: false })
  @ApiQuery({
    name: "from",
    required: false,
    description: "Inclusive offset-bearing instant",
  })
  @ApiQuery({
    name: "to",
    required: false,
    description: "Exclusive offset-bearing instant",
  })
  @ApiQuery({ name: "limit", required: false })
  @ApiQuery({ name: "offset", required: false })
  list(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Query("locationId") locationId?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    const s = selection(auth, tenant, location, res);
    const start = from === undefined ? undefined : appointmentInstant(from);
    const end = to === undefined ? undefined : appointmentInstant(to);
    const comparable = (value: string) =>
      value.replace(
        /\.(\d+)Z$/,
        (_, fraction: string) => `.${fraction.padEnd(6, "0")}Z`,
      );
    if (start && end && comparable(start) >= comparable(end))
      throw new BadRequestException("Invalid date range");
    return mapErrors(async () => ({
      items: await this.service.list(s, {
        ...pagination(limit, offset),
        locationId:
          locationId === undefined ? undefined : decimalId(locationId),
        from: start,
        to: end,
      }),
    }));
  }
  @Get(":id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: AppointmentResponse })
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
  @Post()
  @Header("Cache-Control", "no-store")
  @ApiCreatedResponse({ type: AppointmentResponse })
  create(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Body() body: CreateAppointmentDto,
  ) {
    return mapErrors(() =>
      this.service.create(
        selection(auth, tenant, location, res),
        input(body.appointment),
      ),
    );
  }
  @Patch(":id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: AppointmentResponse })
  update(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: UpdateAppointmentDto,
  ) {
    return mapErrors(() =>
      this.service.update(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
        input(body.appointment),
      ),
    );
  }
  @Post(":id/cancel")
  @Header("Cache-Control", "no-store")
  @ApiCreatedResponse({ type: AppointmentResponse })
  cancel(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: CancelAppointmentDto,
  ) {
    return mapErrors(() =>
      this.service.cancel(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
      ),
    );
  }
  @Post(":id/delete")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: AppointmentVersionResponse,
    description:
      "Requires appointment.read, appointment.delete and a current, unconverted scheduled appointment at the selected location.",
  })
  delete(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: AppointmentVersionBody,
  ) {
    return mapErrors(() =>
      this.service.delete(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
      ),
    );
  }
}

@ApiTags("trash")
@ApiBearerAuth("staffAccess")
@ApiHeader({ name: "X-Tenant-Id", required: true })
@ApiHeader({ name: "X-Location-Id", required: true })
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@Controller("trash/appointments")
export class AppointmentTrashController {
  constructor(
    @Inject(AppointmentService) private readonly service: AppointmentService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiQuery({
    name: "limit",
    required: false,
    schema: { type: "integer", minimum: 1, maximum: 100, default: 25 },
  })
  @ApiQuery({
    name: "offset",
    required: false,
    schema: { type: "integer", minimum: 0, maximum: 1000000, default: 0 },
  })
  @ApiOkResponse({
    type: TrashedAppointmentListResponse,
    description:
      "Deleted appointments at the selected location. Requires appointment.read, appointment.delete and trash.read.",
  })
  list(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Query("limit") limit: unknown,
    @Query("offset") offset: unknown,
  ) {
    return mapErrors(async () => {
      const s = selection(auth, tenant, location, res);
      const page = pagination(limit, offset);
      return {
        items: await this.service.listDeleted(s, page.limit, page.offset),
      };
    });
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: TrashedAppointmentResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  detail(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
  ) {
    return mapErrors(() =>
      this.service.deletedDetail(
        selection(auth, tenant, location, res),
        decimalId(id),
      ),
    );
  }

  @Post(":id/restore")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: AppointmentVersionResponse,
    description:
      "Also requires trash.restore, the current version and available linked customer and vehicle records.",
  })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  restore(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: AppointmentVersionBody,
  ) {
    return mapErrors(() =>
      this.service.restore(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
      ),
    );
  }
}
