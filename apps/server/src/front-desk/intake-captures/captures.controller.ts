import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CapturesResponseSchema,
  CreateCapturesRequestSchema,
  ErrorResponseSchema,
  type CapturesResponse,
} from '@ge/contracts';
import { createZodDto } from 'nestjs-zod';
import {
  CurrentActor,
  RequireActiveLocation,
  RequirePermissions,
  Tx,
  type Actor,
} from '../../auth/staff/index.js';
import type { Tx as Transaction } from '../../db/tx/tx-runner.js';
import { CapturesService } from './captures.service.js';

class CreateCapturesDto extends createZodDto(CreateCapturesRequestSchema) {}
class CapturesResponseDto extends createZodDto(CapturesResponseSchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('visits')
@Controller('visits/:id/intake-captures')
export class CapturesController {
  constructor(private readonly captures: CapturesService) {}

  @Post()
  @RequirePermissions('visit.create')
  @RequireActiveLocation()
  @ApiOperation({
    operationId: 'createIntakeCaptures',
    summary: 'Record what was confirmed for plate, VIN and odometer next to the OCR proposal',
  })
  @ApiResponse({ status: 201, type: CapturesResponseDto })
  @ApiResponse({ status: 403, type: ErrorDto, description: 'wrong_location' })
  @ApiResponse({ status: 404, type: ErrorDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'visit_not_open or capture_exists' })
  @ApiResponse({ status: 422, type: ErrorDto, description: 'capture_mismatch or asset_invalid' })
  create(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateCapturesDto,
  ): Promise<CapturesResponse> {
    return this.captures.create(tx, actor, id, body);
  }
}
