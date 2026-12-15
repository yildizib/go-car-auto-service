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
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { Response } from "express";
import { StaffAuthFailure } from "../../../application/staff-auth/service";
import {
  StaffContextInputError,
  StaffContextUnavailable,
} from "../../../application/staff-context/service";
import {
  VehicleFailure,
  VehicleService,
} from "../../../application/vehicle/service";
import { VehicleValidationError } from "../../../domain/vehicle/vehicle";
import { VehicleSelection } from "../../../ports/vehicle";
import { decimalId, pagination } from "../contracts/scalars";
import { ErrorResponse } from "../contracts/responses";

export class VehicleDto {
  @ApiProperty() @IsString() @MaxLength(500) plate!: string;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  plateCountry?: string | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  vin?: string | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  make?: string | null;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  model?: string | null;
  @ApiProperty({ enum: ["active", "inactive"] })
  @IsIn(["active", "inactive"])
  status!: "active" | "inactive";
}
export class CreateVehicleDto {
  @ApiProperty({ type: VehicleDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => VehicleDto)
  vehicle!: VehicleDto;
  @ApiProperty() @IsString() customerId!: string;
}
export class UpdateVehicleDto {
  @ApiProperty() @IsString() version!: string;
  @ApiProperty({ type: VehicleDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => VehicleDto)
  vehicle!: VehicleDto;
}
class AmendDeliveredVehicleDto extends UpdateVehicleDto {
  @ApiProperty({
    description:
      "Mandatory amendment reason, up to 5000 code points after trimming",
  })
  @IsString()
  reason!: string;
}
export class AssociateDto {
  @ApiProperty() @IsString() version!: string;
  @ApiProperty() @IsString() customerId!: string;
}
export class VehicleResponse extends VehicleDto {
  @ApiProperty() id!: string;
  @ApiProperty() version!: string;
}
class VehicleAmendmentPreviewResponse {
  @ApiProperty() id!: string;
  @ApiProperty() version!: string;
  @ApiProperty({ type: VehicleDto }) currentVehicle!: VehicleDto;
  @ApiProperty({ type: VehicleDto }) proposedVehicle!: VehicleDto;
}
export class AssociationResponse {
  @ApiProperty() id!: string;
  @ApiProperty() customerId!: string;
  @ApiProperty({ format: "date-time" }) validFrom!: string;
  @ApiProperty({ format: "date-time", type: String, nullable: true }) validTo!:
    | string
    | null;
}
export class VehicleDetailResponse extends VehicleResponse {
  @ApiProperty() delivered!: boolean;
  @ApiProperty({ type: [AssociationResponse] })
  associations!: AssociationResponse[];
}
export class VehicleListResponse {
  @ApiProperty({ type: [VehicleResponse] }) items!: VehicleResponse[];
}
class VehicleVersionBody {
  @ApiProperty() @IsString() version!: string;
}
class VehicleVersionResponse extends VehicleVersionBody {
  @ApiProperty() id!: string;
}
class TrashedVehicleResponse extends VehicleResponse {
  @ApiProperty({ format: "date-time" }) deletedAt!: string;
  @ApiProperty() deletedBy!: string;
}
class TrashedVehicleDetailResponse extends TrashedVehicleResponse {
  @ApiProperty() delivered!: boolean;
  @ApiProperty({ type: [AssociationResponse] })
  associations!: AssociationResponse[];
}
class TrashedVehicleListResponse {
  @ApiProperty({ type: [TrashedVehicleResponse] })
  items!: TrashedVehicleResponse[];
}
function selection(
  auth: string | undefined,
  tenant: string | undefined,
  location: string | undefined,
  res: Response,
): VehicleSelection {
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
      error instanceof VehicleValidationError ||
      error instanceof StaffContextInputError
    )
      throw new BadRequestException("Invalid vehicle data");
    if (error instanceof VehicleFailure) {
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

@ApiTags("vehicles")
@ApiBearerAuth("staffAccess")
@ApiHeader({ name: "X-Tenant-Id", required: true })
@ApiHeader({ name: "X-Location-Id", required: true })
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiNotFoundResponse({ type: ErrorResponse })
@ApiConflictResponse({ type: ErrorResponse })
@Controller("vehicles")
export class VehicleController {
  constructor(
    @Inject(VehicleService) private readonly service: VehicleService,
  ) {}
  @Post(":id/delete")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: VehicleVersionResponse,
    description:
      "Requires vehicle.read, vehicle.delete and the current version. A delivered vehicle or active service reference blocks deletion.",
  })
  delete(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: VehicleVersionBody,
  ) {
    return mapErrors(() =>
      this.service.delete(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
      ),
    );
  }
  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: VehicleListResponse })
  @ApiQuery({ name: "search", required: false })
  @ApiQuery({ name: "limit", required: false })
  @ApiQuery({ name: "offset", required: false })
  list(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Query("search") search?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    const s = selection(auth, tenant, location, res);
    if (
      search !== undefined &&
      (typeof search !== "string" || search.length > 500)
    )
      throw new BadRequestException("Invalid search");
    const page = pagination(limit, offset);
    return mapErrors(async () => ({
      items: await this.service.list(s, search ?? "", page.limit, page.offset),
    }));
  }
  @Get(":id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: VehicleDetailResponse })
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
  @ApiCreatedResponse({ type: VehicleResponse })
  create(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Body() body: CreateVehicleDto,
  ) {
    return mapErrors(() =>
      this.service.create(
        selection(auth, tenant, location, res),
        body.vehicle,
        decimalId(body.customerId),
      ),
    );
  }
  @Patch(":id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: VehicleResponse })
  update(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: UpdateVehicleDto,
  ) {
    return mapErrors(() =>
      this.service.update(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
        body.vehicle,
      ),
    );
  }
  @Post(":id/amend/preview")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: VehicleAmendmentPreviewResponse,
    description:
      "Requires vehicle.read and vehicle.amend_delivered in an assigned active location. Does not update or audit the vehicle.",
  })
  previewAmendDelivered(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: UpdateVehicleDto,
  ) {
    return mapErrors(() =>
      this.service.previewAmendDelivered(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
        body.vehicle,
      ),
    );
  }
  @Post(":id/amend")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: VehicleResponse,
    description:
      "Requires vehicle.read and vehicle.amend_delivered in an assigned active location. Updates master data and audits the reason.",
  })
  amendDelivered(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: AmendDeliveredVehicleDto,
  ) {
    return mapErrors(() =>
      this.service.amendDelivered(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
        body.vehicle,
        body.reason,
      ),
    );
  }
  @Post(":id/customer")
  @Header("Cache-Control", "no-store")
  @ApiCreatedResponse({ type: VehicleResponse })
  associate(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: AssociateDto,
  ) {
    return mapErrors(() =>
      this.service.associate(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
        decimalId(body.customerId),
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
@Controller("trash/vehicles")
export class VehicleTrashController {
  constructor(
    @Inject(VehicleService) private readonly service: VehicleService,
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
    type: TrashedVehicleListResponse,
    description:
      "Deleted vehicles in the selected tenant. Requires vehicle.read, vehicle.delete and trash.read.",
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
  @ApiOkResponse({ type: TrashedVehicleDetailResponse })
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
    type: VehicleVersionResponse,
    description:
      "Also requires trash.restore, the current version, an eligible customer association and an available VIN.",
  })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  restore(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: VehicleVersionBody,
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
