import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CancelVisitRequestSchema,
  CloseVisitRequestSchema,
  ErrorResponseSchema,
  ListVisitsQuerySchema,
  OpenVisitRequestSchema,
  VisitDetailViewSchema,
  VisitViewSchema,
  type VisitDetailView,
  type VisitView,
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
import { VisitClosureService } from './visit-closure.service.js';
import { VisitsService } from './visits.service.js';

class OpenVisitDto extends createZodDto(OpenVisitRequestSchema) {}
class ListVisitsDto extends createZodDto(ListVisitsQuerySchema) {}
class CloseVisitDto extends createZodDto(CloseVisitRequestSchema) {}
class CancelVisitDto extends createZodDto(CancelVisitRequestSchema) {}
class VisitViewDto extends createZodDto(VisitViewSchema) {}
class VisitDetailViewDto extends createZodDto(VisitDetailViewSchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('front-desk')
@Controller('visits')
export class VisitsController {
  constructor(
    private readonly visits: VisitsService,
    private readonly closure: VisitClosureService,
  ) {}

  @Get()
  @RequirePermissions('visit.read')
  @ApiOperation({ operationId: 'listVisits', summary: 'Visits opened in a half-open UTC range' })
  @ApiResponse({ status: 200, type: [VisitViewDto] })
  list(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Query() query: ListVisitsDto,
  ): Promise<VisitView[]> {
    return this.visits.list(tx, actor, query);
  }

  @Post()
  @RequirePermissions('visit.create')
  @RequireActiveLocation()
  @ApiOperation({ operationId: 'openVisit', summary: 'Receive a vehicle and open a visit' })
  @ApiResponse({ status: 201, type: VisitDetailViewDto })
  @ApiResponse({
    status: 409,
    type: ErrorDto,
    description:
      'customer_not_current, customer_inactive, vehicle_inactive, appointment_already_converted, appointment_not_scheduled',
  })
  open(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Body() body: OpenVisitDto,
  ): Promise<VisitDetailView> {
    return this.visits.open(tx, actor, body);
  }

  @Get(':id')
  @RequirePermissions('visit.read')
  @ApiOperation({ operationId: 'getVisit', summary: 'Visit with handovers and timeline' })
  @ApiResponse({ status: 200, type: VisitDetailViewDto })
  @ApiResponse({ status: 404, type: ErrorDto })
  get(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<VisitDetailView> {
    return this.visits.get(tx, actor, id);
  }

  @Post(':id/close')
  @HttpCode(200)
  @RequirePermissions('visit.close')
  @RequireActiveLocation()
  @ApiOperation({ operationId: 'closeVisit', summary: 'Hand the vehicle over and lock the visit' })
  @ApiResponse({ status: 200, type: VisitDetailViewDto })
  @ApiResponse({
    status: 400,
    type: ErrorDto,
    description: 'pending_reason_required, or a validation error',
  })
  @ApiResponse({ status: 403, type: ErrorDto, description: 'missing permission or wrong_location' })
  @ApiResponse({ status: 404, type: ErrorDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'visit_not_open, version_conflict' })
  close(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CloseVisitDto,
  ): Promise<VisitDetailView> {
    return this.closure.close(tx, actor, id, body);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('visit.cancel')
  @RequireActiveLocation()
  @ApiOperation({ operationId: 'cancelVisit', summary: 'Cancel an open visit with a reason' })
  @ApiResponse({ status: 200, type: VisitDetailViewDto })
  @ApiResponse({ status: 400, type: ErrorDto })
  @ApiResponse({ status: 403, type: ErrorDto, description: 'missing permission or wrong_location' })
  @ApiResponse({ status: 404, type: ErrorDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'visit_not_open, version_conflict' })
  cancel(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CancelVisitDto,
  ): Promise<VisitDetailView> {
    return this.closure.cancel(tx, actor, id, body);
  }
}
