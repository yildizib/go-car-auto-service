import {
  BadRequestException,
  Body,
  Controller,
  ConflictException,
  ForbiddenException,
  Get,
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
  ApiBearerAuth,
  ApiHeader,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiQuery,
  ApiProperty,
  ApiTags,
} from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDefined,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { Response } from "express";
import { StaffAuthFailure } from "../../../application/staff-auth/service";
import {
  TemplateFailure,
  TemplateService,
} from "../../../application/templates/service";
import {
  StaffContextInputError,
  StaffContextUnavailable,
} from "../../../application/staff-context/service";
import { TemplateSelection } from "../../../ports/templates";
import { decimalId, pagination } from "../contracts/scalars";
import { ErrorResponse } from "../contracts/responses";
import {
  CreatedTemplateResponse,
  PublishedChoiceListResponse,
  RevisionDetailResponse,
  RevisionListResponse,
  RevisionResponse,
  TemplateListResponse,
} from "./responses";

export class LabelsInput {
  @ApiProperty() @IsString() @Matches(/\S/) @MaxLength(500) tr!: string;
  @ApiProperty() @IsString() @Matches(/\S/) @MaxLength(500) en!: string;
  @ApiProperty() @IsString() @Matches(/\S/) @MaxLength(500) es!: string;
}
export class DraftInput {
  @ApiProperty({ type: LabelsInput })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => LabelsInput)
  title!: LabelsInput;
  @ApiProperty({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  suggestAtKm!: number | null;
  @ApiProperty({ type: [LabelsInput] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => LabelsInput)
  items!: LabelsInput[];
}
export class CreateInput extends DraftInput {
  @ApiProperty() @IsString() @Matches(/\S/) @MaxLength(100) code!: string;
}
export class RevisionInput extends DraftInput {
  @ApiProperty({ type: String }) @IsString() version!: string;
}
export class VersionInput {
  @ApiProperty({ type: String }) @IsString() version!: string;
}

function selection(
  auth: string | undefined,
  tenant: string | undefined,
  location: string | undefined,
  res: Response,
): TemplateSelection {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(auth ?? "");
  res.setHeader("Cache-Control", "no-store");
  if (!match) throw new UnauthorizedException("Invalid session");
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
  } catch (e) {
    if (e instanceof TemplateFailure) {
      if (e.kind === "forbidden") throw new ForbiddenException(e.message);
      if (e.kind === "not_found") throw new NotFoundException(e.message);
      throw new ConflictException(e.message);
    }
    if (e instanceof StaffContextInputError)
      throw new BadRequestException("Invalid identifier");
    if (e instanceof StaffContextUnavailable)
      throw new ForbiddenException("Selection unavailable");
    if (e instanceof StaffAuthFailure) {
      if (e.kind === "change_required" || e.kind === "expired")
        throw new ForbiddenException("Password change required");
      throw new UnauthorizedException("Invalid session");
    }
    throw e;
  }
}
function draft(input: DraftInput) {
  return {
    title: input.title,
    suggestAtKm: input.suggestAtKm ?? null,
    items: input.items,
  };
}

@ApiTags("maintenance templates")
@ApiBearerAuth("staffAccess")
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiConflictResponse({ type: ErrorResponse })
@ApiNotFoundResponse({ type: ErrorResponse })
@ApiHeader({ name: "X-Tenant-Id", required: true, schema: { type: "string" } })
@ApiHeader({
  name: "X-Location-Id",
  required: true,
  schema: { type: "string" },
})
@Controller("templates")
export class TemplateController {
  constructor(
    @Inject(TemplateService) private readonly service: TemplateService,
  ) {}

  @Get()
  @ApiOperation({
    summary: "List templates",
    description: "Requires template.manage.",
  })
  @ApiOkResponse({ type: TemplateListResponse })
  @ApiQuery({ name: "limit", required: false, type: String })
  @ApiQuery({ name: "offset", required: false, type: String })
  list(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Query("limit") limit: string,
    @Query("offset") offset: string,
  ) {
    const s = selection(auth, tenant, location, res);
    const page = pagination(limit, offset);
    return map(() => this.service.list(s, page.limit, page.offset));
  }
  @Get("published")
  @ApiOperation({
    summary: "List published choices",
    description:
      "Requires checklist.apply. Mileage suggestions do not select a revision automatically.",
  })
  @ApiOkResponse({ type: PublishedChoiceListResponse })
  @ApiQuery({ name: "limit", required: false, type: String })
  @ApiQuery({ name: "offset", required: false, type: String })
  @ApiQuery({ name: "mileageKm", required: false, type: String })
  choices(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Query("limit") limit: string,
    @Query("offset") offset: string,
    @Query("mileageKm") mileageKm?: string,
  ) {
    const s = selection(auth, tenant, location, res);
    const page = pagination(limit, offset);
    if (
      mileageKm !== undefined &&
      (!/^(0|[1-9][0-9]{0,9})$/.test(mileageKm) ||
        Number(mileageKm) > 2147483647)
    )
      throw new BadRequestException("Invalid mileage");
    return map(() =>
      this.service.choices(
        s,
        page.limit,
        page.offset,
        mileageKm === undefined ? undefined : Number(mileageKm),
      ),
    );
  }
  @Get("published/:id")
  @ApiOperation({
    summary: "Read a published choice",
    description: "Requires checklist.apply.",
  })
  @ApiOkResponse({ type: RevisionDetailResponse })
  publishedDetail(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
  ) {
    const s = selection(auth, tenant, location, res);
    return map(() => this.service.detail(s, decimalId(id), true));
  }
  @Get("revisions/:id")
  @ApiOperation({
    summary: "Read a revision",
    description: "Requires template.manage.",
  })
  @ApiOkResponse({ type: RevisionDetailResponse })
  detail(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
  ) {
    const s = selection(auth, tenant, location, res);
    return map(() => this.service.detail(s, decimalId(id)));
  }
  @Get(":id/revisions")
  @ApiOperation({
    summary: "List revisions",
    description: "Requires template.manage.",
  })
  @ApiOkResponse({ type: RevisionListResponse })
  @ApiQuery({ name: "limit", required: false, type: String })
  @ApiQuery({ name: "offset", required: false, type: String })
  revisions(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Query("limit") limit: string,
    @Query("offset") offset: string,
  ) {
    const s = selection(auth, tenant, location, res);
    const page = pagination(limit, offset);
    return map(() =>
      this.service.revisions(s, decimalId(id), page.limit, page.offset),
    );
  }
  @Post()
  @ApiOperation({
    summary: "Create a template and draft",
    description: "Requires template.manage at the selected location.",
  })
  @ApiCreatedResponse({ type: CreatedTemplateResponse })
  create(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Body() body: CreateInput,
  ) {
    const s = selection(auth, tenant, location, res);
    return map(() => this.service.create(s, body.code, draft(body)));
  }
  @Post(":id/revisions")
  @ApiOperation({
    summary: "Create a draft revision",
    description: "Requires template.manage and the current template version.",
  })
  @ApiCreatedResponse({ type: RevisionResponse })
  createNext(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: RevisionInput,
  ) {
    const s = selection(auth, tenant, location, res);
    return map(() =>
      this.service.createRevision(
        s,
        decimalId(id),
        decimalId(body.version),
        draft(body),
      ),
    );
  }
  @Patch("revisions/:id")
  @ApiOperation({
    summary: "Edit a draft",
    description: "Requires template.manage and the current revision version.",
  })
  @ApiOkResponse({ type: RevisionResponse })
  edit(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: RevisionInput,
  ) {
    const s = selection(auth, tenant, location, res);
    return map(() =>
      this.service.edit(s, decimalId(id), decimalId(body.version), draft(body)),
    );
  }
  @Post("revisions/:id/publish")
  @ApiOperation({
    summary: "Publish a draft",
    description:
      "Requires template.manage and the current revision version; publication freezes the revision.",
  })
  @ApiOkResponse({ type: RevisionResponse })
  @HttpCode(200)
  publish(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: VersionInput,
  ) {
    const s = selection(auth, tenant, location, res);
    return map(() =>
      this.service.transition(
        s,
        decimalId(id),
        decimalId(body.version),
        "publish",
      ),
    );
  }
  @Post("revisions/:id/delete")
  @ApiOperation({
    summary: "Delete a draft",
    description:
      "Requires template.manage and the current revision version. Published revisions cannot be deleted.",
  })
  @ApiOkResponse({ type: RevisionResponse })
  @HttpCode(200)
  deleteDraft(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: VersionInput,
  ) {
    const s = selection(auth, tenant, location, res);
    return map(() =>
      this.service.transition(
        s,
        decimalId(id),
        decimalId(body.version),
        "delete",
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
@Controller("trash/template-revisions")
export class TemplateRevisionTrashController {
  constructor(
    @Inject(TemplateService) private readonly service: TemplateService,
  ) {}

  @Get()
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
    type: RevisionListResponse,
    description:
      "Deleted drafts in the selected tenant. Requires template.manage and trash.read.",
  })
  list(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Query("limit") limit: unknown,
    @Query("offset") offset: unknown,
  ) {
    const s = selection(auth, tenant, location, res);
    return map(async () => {
      const page = pagination(limit, offset);
      return {
        items: await this.service.listDeletedDrafts(s, page.limit, page.offset),
      };
    });
  }

  @Get(":id")
  @ApiOkResponse({ type: RevisionResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  detail(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
  ) {
    const s = selection(auth, tenant, location, res);
    return map(() => this.service.deletedDraft(s, decimalId(id)));
  }

  @Post(":id/restore")
  @HttpCode(200)
  @ApiOkResponse({
    type: RevisionResponse,
    description:
      "Also requires trash.restore, the current version, an active template and an available revision number.",
  })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  restore(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: VersionInput,
  ) {
    const s = selection(auth, tenant, location, res);
    return map(() =>
      this.service.restoreDraft(s, decimalId(id), decimalId(body.version)),
    );
  }
}
