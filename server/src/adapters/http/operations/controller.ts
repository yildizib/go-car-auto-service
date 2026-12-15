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
  ApiBody,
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
import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from "class-validator";
import { Response } from "express";
import {
  freeOperationTitleLimit,
  OperationFailure,
  OperationInvalid,
  operationNoteLimit,
  OperationService,
  partQuantityPattern,
  partTextLimit,
} from "../../../application/operations/service";
import { StaffAuthFailure } from "../../../application/staff-auth/service";
import {
  StaffContextInputError,
  StaffContextUnavailable,
} from "../../../application/staff-context/service";
import { ChecklistState } from "../../../ports/operations";
import { decimalId, pagination } from "../contracts/scalars";
import { ErrorResponse } from "../contracts/responses";

class OperationTextDto {
  @ValidateIf((_input, value) => value !== undefined)
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  note?: string | null;
}
class CreateOperationDto extends OperationTextDto {
  @ValidateIf((_input, value) => value !== undefined)
  @IsIn(["free"])
  kind?: "free";

  @IsOptional()
  @IsString()
  revisionId?: string | null;
}
class EditOperationDto extends OperationTextDto {
  @IsString() version!: string;
}

const decimalString = {
  type: "string" as const,
  pattern: "^[1-9][0-9]*$",
  maxLength: 19,
};
const maintenanceNote = {
  type: "string",
  nullable: true,
  maxLength: operationNoteLimit,
};
const freeText = {
  title: {
    type: "string",
    description: `Required, 1–${freeOperationTitleLimit} characters after trimming.`,
  },
  note: {
    type: "string",
    description: `Required, 1–${operationNoteLimit} characters after trimming.`,
  },
};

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
class PartBody {
  @ApiProperty({
    description: `Nonblank, at most ${partTextLimit} code points after trimming`,
  })
  @IsString()
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  code?: string | null;

  @ApiProperty({
    pattern: partQuantityPattern,
    description: "Positive decimal string",
  })
  @IsString()
  quantity!: string;
}

class VersionBody {
  @ApiProperty(decimalString)
  @IsString()
  version!: string;
}

class EditPartBody extends PartBody {
  @ApiProperty(decimalString)
  @IsString()
  version!: string;
}

class PartResponse {
  @ApiProperty(decimalString) id!: string;
  @ApiProperty(decimalString) operationId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) code!: string | null;
  @ApiProperty({ pattern: partQuantityPattern }) quantity!: string;
  @ApiProperty(decimalString) version!: string;
  @ApiProperty({ format: "date-time" }) createdAt!: string;
  @ApiProperty(decimalString) createdBy!: string;
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  updatedAt!: string | null;
  @ApiProperty({ ...decimalString, nullable: true }) updatedBy!: string | null;
}

class PartListResponse {
  @ApiProperty({ type: [PartResponse] }) items!: PartResponse[];
}

class VersionedRecordResponse extends VersionBody {
  @ApiProperty(decimalString) id!: string;
}
class TrashPartResponse extends PartResponse {
  @ApiProperty(decimalString) visitId!: string;
  @ApiProperty(decimalString) locationId!: string;
  @ApiProperty({ format: "date-time" }) deletedAt!: string;
  @ApiProperty(decimalString) deletedBy!: string;
}
class TrashPartListResponse {
  @ApiProperty({ type: [TrashPartResponse] }) items!: TrashPartResponse[];
}

class OperationResponse {
  @ApiProperty() id!: string;
  @ApiProperty() tenantId!: string;
  @ApiProperty() visitId!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    description: "Published revision ID for maintenance; null for free work.",
  })
  templateRevisionId!: string | null;
  @ApiProperty({ enum: ["maintenance", "free"] }) kind!: string;
  @ApiProperty({ type: String, nullable: true }) title!: string | null;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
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
  @ApiProperty({ type: [ItemResponse], description: "Empty for free work." })
  items!: ItemResponse[];
}
class OperationListResponse {
  @ApiProperty({ type: [OperationResponse] }) items!: OperationResponse[];
}
class TrashOperationResponse extends OperationResponse {
  @ApiProperty(decimalString) locationId!: string;
  @ApiProperty({ format: "date-time" }) deletedAt!: string;
  @ApiProperty(decimalString) deletedBy!: string;
}
class TrashOperationListResponse {
  @ApiProperty({ type: [TrashOperationResponse] })
  items!: TrashOperationResponse[];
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
  @ApiBody({
    schema: {
      oneOf: [
        {
          type: "object",
          title: "Create maintenance operation",
          additionalProperties: false,
          required: ["revisionId"],
          properties: { revisionId: decimalString, note: maintenanceNote },
        },
        {
          type: "object",
          title: "Create free operation",
          additionalProperties: false,
          required: ["kind", "title", "note"],
          properties: { kind: { type: "string", enum: ["free"] }, ...freeText },
        },
      ],
    },
  })
  @ApiCreatedResponse({
    type: OperationDetailResponse,
    description:
      "Requires operation.create. Maintenance also requires checklist.apply and a published revision.",
  })
  create(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("visitId") visitId: string,
    @Body() body: CreateOperationDto,
  ) {
    return mapErrors(async () => {
      const context = selection(auth, tenant, location, res);
      const id = decimalId(visitId);
      const input = { title: body.title, note: body.note };
      if (body.kind === "free") {
        if (body.revisionId !== undefined) throw new OperationInvalid();
        return this.service.createFree(context, id, input);
      }
      return this.service.create(
        context,
        id,
        decimalId(body.revisionId),
        input,
      );
    });
  }
  @Patch(":operationId")
  @Header("Cache-Control", "no-store")
  @ApiBody({
    schema: {
      description: "Use the body for the operation's existing kind.",
      oneOf: [
        {
          type: "object",
          title: "Edit maintenance operation",
          additionalProperties: false,
          required: ["version"],
          properties: { version: decimalString, note: maintenanceNote },
        },
        {
          type: "object",
          title: "Edit free operation",
          additionalProperties: false,
          required: ["version", "title", "note"],
          properties: {
            version: decimalString,
            title: freeText.title,
            note: {
              ...freeText.note,
              nullable: true,
              description: `At most ${operationNoteLimit} characters after trimming. Null or blank requires a current operation image.`,
            },
          },
        },
      ],
    },
  })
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
        { title: body.title, note: body.note },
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

  @Post(":operationId/void")
  @Header("Cache-Control", "no-store")
  @HttpCode(200)
  @ApiOkResponse({
    type: VersionedRecordResponse,
    description:
      "Requires operation.void_open and the current version at the open visit's location.",
  })
  voidOperation(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("visitId") visitId: string,
    @Param("operationId") id: string,
    @Body() body: VersionBody,
  ) {
    return mapErrors(() =>
      this.service.voidOperation(
        selection(auth, tenant, location, res),
        decimalId(visitId),
        decimalId(id),
        decimalId(body.version),
      ),
    );
  }
  @Get(":operationId/parts")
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
    type: PartListResponse,
    description: "Requires visit.read. Excludes voided records.",
  })
  listParts(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("visitId") visitId: string,
    @Param("operationId") operationId: string,
    @Query("limit") limit: unknown,
    @Query("offset") offset: unknown,
  ) {
    return mapErrors(async () => {
      const { limit: size, offset: start } = pagination(limit, offset);
      const items = await this.service.listParts(
        selection(auth, tenant, location, res),
        decimalId(visitId),
        decimalId(operationId),
        size,
        start,
      );
      return { items };
    });
  }

  @Post(":operationId/parts")
  @Header("Cache-Control", "no-store")
  @ApiCreatedResponse({
    type: PartResponse,
    description: "Requires operation.update_open at the open visit's location.",
  })
  addPart(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("visitId") visitId: string,
    @Param("operationId") operationId: string,
    @Body() body: PartBody,
  ) {
    return mapErrors(() =>
      this.service.changePart(
        selection(auth, tenant, location, res),
        decimalId(visitId),
        decimalId(operationId),
        { kind: "add", value: body },
      ),
    );
  }

  @Patch(":operationId/parts/:partId")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: PartResponse,
    description: "Requires operation.update_open at the open visit's location.",
  })
  editPart(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("visitId") visitId: string,
    @Param("operationId") operationId: string,
    @Param("partId") partId: string,
    @Body() body: EditPartBody,
  ) {
    return mapErrors(() =>
      this.service.changePart(
        selection(auth, tenant, location, res),
        decimalId(visitId),
        decimalId(operationId),
        {
          kind: "edit",
          id: decimalId(partId),
          version: decimalId(body.version),
          value: body,
        },
      ),
    );
  }

  @Post(":operationId/parts/:partId/void")
  @Header("Cache-Control", "no-store")
  @HttpCode(200)
  @ApiOkResponse({
    type: VersionedRecordResponse,
    description: "Requires operation.void_open at the open visit's location.",
  })
  voidPart(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("visitId") visitId: string,
    @Param("operationId") operationId: string,
    @Param("partId") partId: string,
    @Body() body: VersionBody,
  ) {
    return mapErrors(() =>
      this.service.changePart(
        selection(auth, tenant, location, res),
        decimalId(visitId),
        decimalId(operationId),
        {
          kind: "void",
          id: decimalId(partId),
          version: decimalId(body.version),
        },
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
@Controller("trash/operation-parts")
export class OperationPartTrashController {
  constructor(
    @Inject(OperationService) private readonly service: OperationService,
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
    type: TrashPartListResponse,
    description:
      "Voided parts at the selected location. Requires visit.read, operation.void_open and trash.read.",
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
      const { limit: size, offset: start } = pagination(limit, offset);
      return {
        items: await this.service.listVoidedParts(
          selection(auth, tenant, location, res),
          size,
          start,
        ),
      };
    });
  }

  @Get(":partId")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: TrashPartResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  detail(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("partId") partId: string,
  ) {
    return mapErrors(() =>
      this.service.voidedPart(
        selection(auth, tenant, location, res),
        decimalId(partId),
      ),
    );
  }

  @Post(":partId/restore")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: PartResponse,
    description:
      "Also requires trash.restore and an active parent operation on an open visit.",
  })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  restore(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("partId") partId: string,
    @Body() body: VersionBody,
  ) {
    return mapErrors(() =>
      this.service.restorePart(
        selection(auth, tenant, location, res),
        decimalId(partId),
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
@Controller("trash/operations")
export class OperationTrashController {
  constructor(
    @Inject(OperationService) private readonly service: OperationService,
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
    type: TrashOperationListResponse,
    description:
      "Voided operations at the selected location. Requires visit.read, operation.void_open and trash.read.",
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
        items: await this.service.listVoidedOperations(
          s,
          page.limit,
          page.offset,
        ),
      };
    });
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: TrashOperationResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  detail(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
  ) {
    return mapErrors(() =>
      this.service.voidedOperation(
        selection(auth, tenant, location, res),
        decimalId(id),
      ),
    );
  }

  @Post(":id/restore")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: VersionedRecordResponse,
    description:
      "Also requires trash.restore, the current version and an open visit.",
  })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  restore(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: VersionBody,
  ) {
    return mapErrors(() =>
      this.service.restoreOperation(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
      ),
    );
  }
}
