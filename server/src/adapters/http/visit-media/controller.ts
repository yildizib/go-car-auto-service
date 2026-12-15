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
  HttpException,
  Inject,
  NotFoundException,
  Param,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { Request, Response } from "express";
import { IsString } from "class-validator";
import { normalizeFreeOperationTitle } from "../../../application/operations/service";
import { StaffAuthFailure } from "../../../application/staff-auth/service";
import {
  StaffContextInputError,
  StaffContextUnavailable,
} from "../../../application/staff-context/service";
import {
  OperationMediaUploadTarget,
  VisitMediaAccess,
  VisitMediaAccessError,
  VisitMediaUploadError,
} from "../../../application/media/visit-media-upload";
import { MAX_MEDIA_BYTES } from "../../../ports/media/media-storage";
import { decimalId, pagination } from "../contracts/scalars";
import { ErrorResponse } from "../contracts/responses";

class MediaDto {
  @ApiProperty() id!: string;
  @ApiProperty() version!: string;
  @ApiProperty() visitId!: string;
  @ApiProperty() assetId!: string;
  @ApiProperty({ enum: ["image/jpeg", "image/png"] }) mimeType!: string;
  @ApiProperty({ type: Number }) sizeBytes!: number;
  @ApiProperty() sha256!: string;
  @ApiProperty({ format: "date-time" }) createdAt!: string;
  @ApiPropertyOptional() operationId?: string;
}
class MediaListDto {
  @ApiProperty({ type: [MediaDto] }) items!: MediaDto[];
}
class LinkMediaDto {
  @ApiProperty() @IsString() sourceLinkId!: string;
}
class MediaVersionDto {
  @ApiProperty() @IsString() version!: string;
}
class MediaLinkDto extends MediaVersionDto {
  @ApiProperty() id!: string;
}
class DeletedMediaLinkDto extends MediaLinkDto {
  @ApiProperty() visitId!: string;
  @ApiProperty() locationId!: string;
  @ApiProperty() operationId!: string;
  @ApiProperty() assetId!: string;
  @ApiProperty({ format: "date-time" }) deletedAt!: string;
  @ApiProperty() deletedBy!: string;
}
class DeletedMediaLinkListDto {
  @ApiProperty({ type: [DeletedMediaLinkDto] }) items!: DeletedMediaLinkDto[];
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
async function map<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof HttpException) throw error;
    if (error instanceof StaffAuthFailure) {
      if (error.kind === "expired" || error.kind === "change_required")
        throw new ForbiddenException();
      throw new UnauthorizedException();
    }
    if (error instanceof StaffContextUnavailable)
      throw new ForbiddenException();
    if (error instanceof StaffContextInputError)
      throw new BadRequestException();
    if (
      error instanceof VisitMediaAccessError ||
      error instanceof VisitMediaUploadError
    ) {
      const kind =
        error instanceof VisitMediaAccessError ? error.kind : error.code;
      if (kind === "not_found") throw new NotFoundException();
      if (kind === "forbidden") throw new ForbiddenException();
      if (kind === "conflict") throw new ConflictException();
      if (kind === "invalid_key" || kind === "invalid_size")
        throw new BadRequestException();
      throw new ServiceUnavailableException();
    }
    if (
      error instanceof Error &&
      error.message === "Unsupported or invalid media content"
    )
      throw new UnsupportedMediaTypeException();
    throw new ServiceUnavailableException();
  }
}
async function boundedBody(req: Request, res: Response): Promise<Buffer> {
  if (req.aborted || req.destroyed || req.readableEnded)
    throw new BadRequestException();
  const raw = req.headers["content-length"];
  if (raw && (!/^[0-9]+$/.test(raw) || BigInt(raw) > BigInt(MAX_MEDIA_BYTES))) {
    res.setHeader("Connection", "close");
    req.on("error", () => undefined);
    req.resume();
    throw new PayloadTooLargeException();
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let length = 0;
    const cleanup = () => {
      req.off("data", data);
      req.off("end", end);
      req.off("error", error);
      req.off("aborted", aborted);
    };
    const data = (chunk: Buffer) => {
      length += chunk.length;
      if (length > MAX_MEDIA_BYTES) {
        cleanup();
        res.setHeader("Connection", "close");
        req.on("error", () => undefined);
        req.resume();
        reject(new PayloadTooLargeException());
        return;
      }
      chunks.push(chunk);
    };
    const end = () => {
      cleanup();
      resolve(Buffer.concat(chunks, length));
    };
    const error = () => {
      cleanup();
      reject(new BadRequestException());
    };
    const aborted = () => {
      cleanup();
      reject(new BadRequestException());
    };
    req.on("data", data);
    req.on("end", end);
    req.on("error", error);
    req.on("aborted", aborted);
  });
}

@ApiTags("visit media")
@ApiBearerAuth("staffAccess")
@ApiHeader({ name: "X-Tenant-Id", required: true })
@ApiHeader({ name: "X-Location-Id", required: true })
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiNotFoundResponse({ type: ErrorResponse })
@Controller("visits/:visitId/media")
export class VisitMediaController {
  constructor(
    @Inject(VisitMediaAccess) private readonly media: VisitMediaAccess,
  ) {}

  @Post()
  @ApiHeader({
    name: "Idempotency-Key",
    required: true,
    description: "Canonical lowercase UUID",
  })
  @ApiConsumes("image/jpeg", "image/png")
  @ApiBody({ schema: { type: "string", format: "binary" } })
  @ApiCreatedResponse({ type: MediaDto })
  @ApiOkResponse({ type: MediaDto })
  @ApiResponse({ status: 409, type: ErrorResponse })
  @ApiResponse({ status: 413, type: ErrorResponse })
  @ApiResponse({ status: 415, type: ErrorResponse })
  @ApiResponse({ status: 503, type: ErrorResponse })
  @Header("Cache-Control", "private, no-store")
  async upload(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Headers("idempotency-key") key: string,
    @Param("visitId") id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.uploadImage(
      selection(auth, tenant, location, res),
      decimalId(id),
      key,
      req,
      res,
    );
  }

  private async uploadImage(
    s: ReturnType<typeof selection>,
    visitId: string,
    key: string,
    req: Request,
    res: Response,
    target?: OperationMediaUploadTarget,
  ) {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
        key ?? "",
      )
    )
      throw new BadRequestException();
    const mime = req.headers["content-type"];
    if (mime !== "image/png" && mime !== "image/jpeg")
      throw new UnsupportedMediaTypeException();
    await map(() => this.media.authorizeUpload(s, visitId, target));
    const bytes = await boundedBody(req, res);
    if (!bytes.length) throw new BadRequestException();
    const result = await map(() =>
      this.media.upload(s, visitId, key, mime, bytes, target),
    );
    res.status(result.replayed ? 200 : 201);
    return result.media;
  }

  @Get()
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({ type: MediaListDto })
  list(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Param("visitId") id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return map(() =>
      this.media.list(selection(auth, tenant, location, res), decimalId(id)),
    );
  }

  @Get(":linkId/content")
  @ApiQuery({ name: "download", required: false, type: Boolean })
  @ApiResponse({
    status: 200,
    content: {
      "image/png": { schema: { type: "string", format: "binary" } },
      "image/jpeg": { schema: { type: "string", format: "binary" } },
    },
  })
  @ApiResponse({ status: 503, type: ErrorResponse })
  async content(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Param("visitId") id: string,
    @Param("linkId") linkId: string,
    @Query("download") download: string | undefined,
    @Res() res: Response,
  ) {
    return this.sendContent(
      selection(auth, tenant, location, res),
      decimalId(id),
      decimalId(linkId),
      download,
      res,
    );
  }

  private async sendContent(
    s: ReturnType<typeof selection>,
    visitId: string,
    linkId: string,
    download: string | undefined,
    res: Response,
    operationId?: string,
  ) {
    if (download !== undefined && download !== "true" && download !== "false")
      throw new BadRequestException();
    const result = await map(() =>
      this.media.content(s, visitId, linkId, operationId),
    );
    res.set({
      "Content-Type": result.mimeType,
      "Content-Length": String(result.bytes.length),
      "Content-Disposition": `${download === "true" ? "attachment" : "inline"}; filename="visit-image.${result.mimeType === "image/png" ? "png" : "jpg"}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.send(result.bytes);
  }

  @Post("free-operation")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  @ApiHeader({
    name: "X-Operation-Title",
    required: true,
    description:
      "Percent-encoded UTF-8 title. Creates the operation and its first image atomically.",
  })
  @ApiConsumes("image/jpeg", "image/png")
  @ApiBody({ schema: { type: "string", format: "binary" } })
  @ApiCreatedResponse({ type: MediaDto })
  @ApiOkResponse({ type: MediaDto })
  @ApiResponse({ status: 409, type: ErrorResponse })
  @ApiResponse({ status: 413, type: ErrorResponse })
  @ApiResponse({ status: 415, type: ErrorResponse })
  @ApiResponse({ status: 503, type: ErrorResponse })
  @Header("Cache-Control", "private, no-store")
  createFreeWithImage(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Headers("idempotency-key") key: string,
    @Headers("x-operation-title") encodedTitle: string,
    @Param("visitId") id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const s = selection(auth, tenant, location, res);
    if (typeof encodedTitle !== "string" || encodedTitle.length > 2048)
      throw new BadRequestException();
    let title: string;
    try {
      title = normalizeFreeOperationTitle(decodeURIComponent(encodedTitle));
    } catch {
      throw new BadRequestException();
    }
    return this.uploadImage(s, decimalId(id), key, req, res, {
      kind: "new_free",
      title,
    });
  }

  @Post("operations/:operationId")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  @ApiConsumes("image/jpeg", "image/png")
  @ApiBody({ schema: { type: "string", format: "binary" } })
  @ApiCreatedResponse({ type: MediaDto })
  @ApiOkResponse({ type: MediaDto })
  @ApiResponse({ status: 409, type: ErrorResponse })
  @ApiResponse({ status: 413, type: ErrorResponse })
  @ApiResponse({ status: 415, type: ErrorResponse })
  @ApiResponse({ status: 503, type: ErrorResponse })
  @Header("Cache-Control", "private, no-store")
  uploadToOperation(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Headers("idempotency-key") key: string,
    @Param("visitId") id: string,
    @Param("operationId") operationId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.uploadImage(
      selection(auth, tenant, location, res),
      decimalId(id),
      key,
      req,
      res,
      { kind: "operation", operationId: decimalId(operationId) },
    );
  }

  @Get("operations/:operationId")
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({ type: MediaListDto })
  listOperationMedia(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Param("visitId") id: string,
    @Param("operationId") operationId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return map(() =>
      this.media.list(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(operationId),
      ),
    );
  }

  @Get("operations/:operationId/:linkId/content")
  @ApiQuery({ name: "download", required: false, type: Boolean })
  @ApiResponse({
    status: 200,
    content: {
      "image/png": { schema: { type: "string", format: "binary" } },
      "image/jpeg": { schema: { type: "string", format: "binary" } },
    },
  })
  @ApiResponse({ status: 503, type: ErrorResponse })
  operationMediaContent(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Param("visitId") id: string,
    @Param("operationId") operationId: string,
    @Param("linkId") linkId: string,
    @Query("download") download: string | undefined,
    @Res() res: Response,
  ) {
    return this.sendContent(
      selection(auth, tenant, location, res),
      decimalId(id),
      decimalId(linkId),
      download,
      res,
      decimalId(operationId),
    );
  }

  @Post("operations/:operationId/link")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({ type: MediaLinkDto })
  @ApiResponse({ status: 409, type: ErrorResponse })
  linkOperationMedia(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Param("visitId") id: string,
    @Param("operationId") operationId: string,
    @Res({ passthrough: true }) res: Response,
    @Body() body: LinkMediaDto,
  ) {
    return map(() =>
      this.media.link(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(operationId),
        decimalId(body.sourceLinkId),
      ),
    );
  }

  @Post("operations/:operationId/:linkId/void")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({ type: MediaLinkDto })
  @ApiResponse({ status: 409, type: ErrorResponse })
  voidOperationMedia(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Param("visitId") id: string,
    @Param("operationId") operationId: string,
    @Param("linkId") linkId: string,
    @Res({ passthrough: true }) res: Response,
    @Body() body: MediaVersionDto,
  ) {
    return map(() =>
      this.media.voidLink(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(operationId),
        decimalId(linkId),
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
@Controller("trash/media-links")
export class MediaLinkTrashController {
  constructor(
    @Inject(VisitMediaAccess) private readonly media: VisitMediaAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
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
    type: DeletedMediaLinkListDto,
    description:
      "Voided operation media links at the selected location. Requires visit.read, media.void_open and trash.read.",
  })
  list(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Query("limit") limit: unknown,
    @Query("offset") offset: unknown,
  ) {
    return map(() => {
      const s = selection(auth, tenant, location, res);
      const page = pagination(limit, offset);
      return this.media.listDeletedLinks(s, page.limit, page.offset);
    });
  }

  @Get(":id")
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({ type: DeletedMediaLinkDto })
  @ApiNotFoundResponse({ type: ErrorResponse })
  detail(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
  ) {
    return map(() =>
      this.media.deletedLink(
        selection(auth, tenant, location, res),
        decimalId(id),
      ),
    );
  }

  @Post(":id/restore")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  @ApiOkResponse({
    type: MediaLinkDto,
    description:
      "Also requires trash.restore, the current version, an open visit, an active operation and image, and no replacement link.",
  })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiResponse({ status: 409, type: ErrorResponse })
  restore(
    @Headers("authorization") auth: string,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
    @Body() body: MediaVersionDto,
  ) {
    return map(() =>
      this.media.restoreLink(
        selection(auth, tenant, location, res),
        decimalId(id),
        decimalId(body.version),
      ),
    );
  }
}
