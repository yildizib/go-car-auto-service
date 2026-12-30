import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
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
import { VisitsService } from './visits.service.js';

class OpenVisitDto extends createZodDto(OpenVisitRequestSchema) {}
class ListVisitsDto extends createZodDto(ListVisitsQuerySchema) {}
class VisitViewDto extends createZodDto(VisitViewSchema) {}
class VisitDetailViewDto extends createZodDto(VisitDetailViewSchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('front-desk')
@Controller('visits')
export class VisitsController {
  constructor(private readonly visits: VisitsService) {}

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
}
