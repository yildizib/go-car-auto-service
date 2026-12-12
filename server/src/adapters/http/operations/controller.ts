import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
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
import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import { Response } from "express";
import {
  OperationFailure,
  OperationInvalid,
  OperationService,
} from "../../../application/operations/service";
import { StaffAuthFailure } from "../../../application/staff-auth/service";
import {
  StaffContextInputError,
  StaffContextUnavailable,
} from "../../../application/staff-context/service";
import { ChecklistState } from "../../../ports/operations";
import { decimalId } from "../contracts/scalars";
import { ErrorResponse } from "../contracts/responses";

class CreateOperationDto {
  @ApiProperty() @IsString() revisionId!: string;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  note?: string | null;
}
class EditOperationDto {
  @ApiProperty() @IsString() version!: string;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  note?: string | null;
}
class EditItemDto {
  @ApiProperty() @IsString() operationVersion!: string;
  @ApiProperty() @IsString() version!: string;
  @ApiProperty({ enum: ["pending", "done", "not_applicable"] })
  @IsIn(["pending", "done", "not_applicable"])
  status!: ChecklistState;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notApplicableReason?: string | null;
}
class OperationResponse {
  @ApiProperty() id!: string;
  @ApiProperty() tenantId!: string;
  @ApiProperty() visitId!: string;
  @ApiProperty({ nullable: true }) templateRevisionId!: string | null;
  @ApiProperty() kind!: string;
  @ApiProperty({ nullable: true }) title!: string | null;
  @ApiProperty({ nullable: true }) note!: string | null;
  @ApiProperty() version!: string;
  @ApiProperty({ type: String, format: "date-time" }) createdAt!: string;
  @ApiProperty() createdBy!: string;
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  updatedAt!: string | null;
  @ApiProperty({ nullable: true }) updatedBy!: string | null;
}
class ItemResponse {
  @ApiProperty() id!: string;
  @ApiProperty() tenantId!: string;
  @ApiProperty() operationId!: string;
  @ApiProperty({ nullable: true }) templateItemId!: string | null;
  @ApiProperty() sortOrder!: number;
  @ApiProperty() labelTrSnapshot!: string;
  @ApiProperty() labelEnSnapshot!: string;
  @ApiProperty() labelEsSnapshot!: string;
  @ApiProperty({ enum: ["pending", "done", "not_applicable"] }) status!: string;
  @ApiProperty({ nullable: true }) notApplicableReason!: string | null;
  @ApiProperty() version!: string;
  @ApiProperty({ type: String, format: "date-time" }) createdAt!: string;
  @ApiProperty() createdBy!: string;
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  updatedAt!: string | null;
  @ApiProperty({ nullable: true }) updatedBy!: string | null;
}
class OperationDetailResponse {
  @ApiProperty({ type: OperationResponse }) operation!: OperationResponse;
  @ApiProperty({ type: [ItemResponse] }) items!: ItemResponse[];
}
class OperationListResponse {
  @ApiProperty({ type: [OperationResponse] }) items!: OperationResponse[];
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
      error instanceof OperationInvalid ||
      error instanceof StaffContextInputError
    )
      throw new BadRequestException("Invalid operation data");
    if (error instanceof OperationFailure) {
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
@ApiTags("operations")
@ApiBearerAuth("staffAccess")
@ApiHeader({ name: "X-Tenant-Id", required: true })
@ApiHeader({ name: "X-Location-Id", required: true })
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiNotFoundResponse({ type: ErrorResponse })
@ApiConflictResponse({ type: ErrorResponse })
@Controller("visits/:visitId/operations")
export class OperationsController {
  constructor(
    @Inject(OperationService) private readonly service: OperationService,
  ) {}
  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: OperationListResponse,
    description: "Tenant-wide visit.read access",
  })
  list(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("visitId") visitId: string,
  ) {
    return mapErrors(async () => ({
      items: await this.service.list(
        selection(auth, tenant, location, res),
        decimalId(visitId),
      ),
    }));
  }
  @Get(":operationId")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: OperationDetailResponse })
  detail(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("visitId") visitId: string,
    @Param("operationId") operationId: string,
  ) {
    return mapErrors(() =>
      this.service.detail(
        selection(auth, tenant, location, res),
        decimalId(visitId),
        decimalId(operationId),
      ),
    );
  }
  @Post()
  @Header("Cache-Control", "no-store")
  @ApiCreatedResponse({
    type: OperationDetailResponse,
    description:
      "Requires operation.create and checklist.apply; selected published revision",
  })
  create(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("visitId") visitId: string,
    @Body() body: CreateOperationDto,
  ) {
    return mapErrors(() =>
      this.service.create(
        selection(auth, tenant, location, res),
        decimalId(visitId),
        decimalId(body.revisionId),
        { note: body.note },
      ),
    );
  }
  @Patch(":operationId")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: OperationDetailResponse,
    description: "Requires operation.update_open",
  })
  update(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("visitId") visitId: string,
    @Param("operationId") operationId: string,
    @Body() body: EditOperationDto,
  ) {
    return mapErrors(() =>
      this.service.update(
        selection(auth, tenant, location, res),
        decimalId(visitId),
        decimalId(operationId),
        decimalId(body.version),
        { note: body.note },
      ),
    );
  }
  @Patch(":operationId/items/:itemId")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: OperationDetailResponse,
    description: "Requires checklist.update and both current versions",
  })
  updateItem(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("visitId") visitId: string,
    @Param("operationId") operationId: string,
    @Param("itemId") itemId: string,
    @Body() body: EditItemDto,
  ) {
    return mapErrors(() =>
      this.service.updateItem(
        selection(auth, tenant, location, res),
        decimalId(visitId),
        decimalId(operationId),
        decimalId(body.operationVersion),
        decimalId(itemId),
        decimalId(body.version),
        { status: body.status, notApplicableReason: body.notApplicableReason },
      ),
    );
  }
}
