import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AuditEventViewSchema,
  AuditListQuerySchema,
  AuditListResponseSchema,
  ErrorResponseSchema,
  type AuditEventView,
  type AuditListResponse,
} from '@ge/contracts';
import { createZodDto } from 'nestjs-zod';
import { CurrentActor, RequirePermissions, Tx, type Actor } from '../auth/staff/index.js';
import type { Tx as Transaction } from '../db/tx/tx-runner.js';
import { AuditViewService } from './audit-view.service.js';

class AuditListQueryDto extends createZodDto(AuditListQuerySchema) {}
class AuditListResponseDto extends createZodDto(AuditListResponseSchema) {}
class AuditEventViewDto extends createZodDto(AuditEventViewSchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('audit')
@RequirePermissions('audit.read')
@Controller('audit')
export class AuditViewController {
  constructor(private readonly view: AuditViewService) {}

  @Get()
  @ApiOperation({ operationId: 'listAudit', summary: 'List the tenant audit trail' })
  @ApiResponse({ status: 200, type: AuditListResponseDto })
  @ApiResponse({ status: 400, type: ErrorDto, description: 'bad_cursor' })
  list(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Query() query: AuditListQueryDto,
  ): Promise<AuditListResponse> {
    return this.view.list(tx, actor, query);
  }

  @Get(':id')
  @ApiOperation({ operationId: 'getAuditEvent', summary: 'One audit event' })
  @ApiResponse({ status: 200, type: AuditEventViewDto })
  @ApiResponse({ status: 404, type: ErrorDto })
  get(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AuditEventView> {
    return this.view.get(tx, actor, id);
  }
}
