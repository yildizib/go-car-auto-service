import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ErrorResponseSchema, HistoryViewSchema, type HistoryView } from '@ge/contracts';
import { createZodDto } from 'nestjs-zod';
import { CurrentActor, RequirePermissions, Tx, type Actor } from '../../auth/staff/index.js';
import type { Tx as Transaction } from '../../db/tx/tx-runner.js';
import { HistoryService } from './history.service.js';

class HistoryViewDto extends createZodDto(HistoryViewSchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('front-desk')
@Controller()
export class HistoryController {
  constructor(private readonly history: HistoryService) {}

  @Get('customers/:id/history')
  @RequirePermissions('history.read')
  @ApiOperation({
    operationId: 'getCustomerHistory',
    summary: 'Visits, appointments and timeline of a customer',
  })
  @ApiResponse({ status: 200, type: HistoryViewDto })
  @ApiResponse({ status: 404, type: ErrorDto })
  customer(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<HistoryView> {
    return this.history.customer(tx, actor, id);
  }

  @Get('vehicles/:id/history')
  @RequirePermissions('history.read')
  @ApiOperation({
    operationId: 'getVehicleHistory',
    summary: 'Visits, appointments, owners and timeline of a vehicle',
  })
  @ApiResponse({ status: 200, type: HistoryViewDto })
  @ApiResponse({ status: 404, type: ErrorDto })
  vehicle(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<HistoryView> {
    return this.history.vehicle(tx, actor, id);
  }
}
