import { Controller, HttpCode, Post, Req } from '@nestjs/common';
import { RouteConfig } from '@nestjs/platform-fastify';
import { ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ErrorResponseSchema, ScanResponseSchema, type ScanResponse } from '@ge/contracts';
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
import { IntakeScanService, type ScanInput } from './intake-scan.service.js';

class ScanResponseDto extends createZodDto(ScanResponseSchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

/** Reads the multipart body: a `field` value and one `file` part. */
async function readScan(req: FastifyRequest): Promise<ScanInput> {
  const input: ScanInput = { field: null, file: null, tooLarge: false };
  if (!req.isMultipart()) return input;
  try {
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        if (part.fieldname !== 'file' || input.file) {
          part.file.resume();
          continue;
        }
        input.file = await part.toBuffer();
      } else if (part.fieldname === 'field' && typeof part.value === 'string') {
        input.field = part.value.trim();
      }
    }
  } catch (error) {
    if ((error as { code?: string }).code !== 'FST_REQ_FILE_TOO_LARGE') throw error;
    input.file = null;
    input.tooLarge = true;
  }
  return input;
}

@ApiTags('intake')
@Controller()
export class IntakeScanController {
  constructor(private readonly scans: IntakeScanService) {}

  @Post('intake/scan')
  @HttpCode(200)
  @RequirePermissions('visit.create')
  @RequireActiveLocation()
  @RouteConfig({ rateLimit: { max: 30, timeWindow: '1 minute' } })
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    operationId: 'scanIntakeImage',
    summary:
      'Read a plate, VIN or odometer from a photo (multipart: file, field); nothing is stored',
  })
  @ApiResponse({ status: 200, type: ScanResponseDto })
  @ApiResponse({ status: 400, type: ErrorDto, description: 'field_invalid' })
  @ApiResponse({ status: 413, type: ErrorDto, description: 'file_too_large' })
  @ApiResponse({ status: 415, type: ErrorDto, description: 'unsupported_media_type' })
  @ApiResponse({ status: 422, type: ErrorDto, description: 'file_required' })
  @ApiResponse({ status: 429, type: ErrorDto })
  async scan(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Req() req: FastifyRequest,
  ): Promise<ScanResponse> {
    return this.scans.scan(tx, actor, await readScan(req));
  }
}
