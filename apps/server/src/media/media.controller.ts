import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  StreamableFile,
} from '@nestjs/common';
import { ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  ErrorResponseSchema,
  VisitMediaItemSchema,
  VisitMediaListSchema,
  VoidMediaRequestSchema,
  type VisitMediaItem,
  type VisitMediaList,
} from '@ge/contracts';
import type { FastifyRequest } from 'fastify';
import { createZodDto } from 'nestjs-zod';
import {
  CurrentActor,
  RequireActiveLocation,
  RequirePermissions,
  Tx,
  type Actor,
} from '../auth/staff/index.js';
import type { Tx as Transaction } from '../db/tx/tx-runner.js';
import { MediaService, type UploadInput } from './media.service.js';

class VisitMediaItemDto extends createZodDto(VisitMediaItemSchema) {}
class VisitMediaListDto extends createZodDto(VisitMediaListSchema) {}
class VoidMediaDto extends createZodDto(VoidMediaRequestSchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads the multipart body: optional `operationId` field and one `file` part. */
async function readUpload(req: FastifyRequest): Promise<UploadInput> {
  const input: UploadInput = { file: null, tooLarge: false, operationId: null };
  if (!req.isMultipart()) return input;
  try {
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        if (part.fieldname !== 'file' || input.file) {
          part.file.resume();
          continue;
        }
        input.file = await part.toBuffer();
      } else if (part.fieldname === 'operationId' && typeof part.value === 'string') {
        const value = part.value.trim();
        input.operationId = UUID.test(value) ? value : '00000000-0000-0000-0000-000000000000';
      }
    }
  } catch (error) {
    if ((error as { code?: string }).code !== 'FST_REQ_FILE_TOO_LARGE') throw error;
    input.file = null;
    input.tooLarge = true;
  }
  return input;
}

@ApiTags('media')
@Controller()
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Get('visits/:id/media')
  @RequirePermissions('history.read')
  @ApiOperation({ operationId: 'listVisitMedia', summary: 'Live photos of a visit' })
  @ApiResponse({ status: 200, type: VisitMediaListDto })
  @ApiResponse({ status: 404, type: ErrorDto })
  list(@Tx() tx: Transaction, @Param('id', ParseUUIDPipe) id: string): Promise<VisitMediaList> {
    return this.media.list(tx, id);
  }

  @Post('visits/:id/media')
  @RequirePermissions('media.add')
  @RequireActiveLocation()
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    operationId: 'addVisitMedia',
    summary: 'Upload a photo (multipart: file, optional operationId)',
  })
  @ApiResponse({ status: 201, type: VisitMediaItemDto })
  @ApiResponse({
    status: 409,
    type: ErrorDto,
    description: 'visit_not_open or media_limit_reached',
  })
  @ApiResponse({ status: 413, type: ErrorDto, description: 'file_too_large' })
  @ApiResponse({ status: 415, type: ErrorDto, description: 'unsupported_media_type' })
  @ApiResponse({ status: 422, type: ErrorDto, description: 'operation_invalid or file_required' })
  async add(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: FastifyRequest,
  ): Promise<VisitMediaItem> {
    return this.media.add(tx, actor, id, await readUpload(req));
  }

  @Post('visits/:id/media/:linkId/void')
  @HttpCode(200)
  @RequirePermissions('media.void_open')
  @RequireActiveLocation()
  @ApiOperation({ operationId: 'voidVisitMedia', summary: 'Void a photo link of an open visit' })
  @ApiResponse({ status: 200, type: VisitMediaItemDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'visit_not_open or media_voided' })
  void(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
    @Body() body: VoidMediaDto,
  ): Promise<VisitMediaItem> {
    return this.media.void(tx, actor, id, linkId, body);
  }

  @Get('media/:linkId/content')
  @RequirePermissions('history.read')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, max-age=0')
  @ApiOperation({ operationId: 'getMediaContent', summary: 'The stored image bytes' })
  @ApiResponse({ status: 200, description: 'image bytes' })
  @ApiResponse({ status: 404, type: ErrorDto })
  async content(
    @Tx() tx: Transaction,
    @Param('linkId', ParseUUIDPipe) linkId: string,
  ): Promise<StreamableFile> {
    const file = await this.media.content(tx, linkId);
    return new StreamableFile(file.stream, { type: file.mimeType, length: file.size });
  }
}
