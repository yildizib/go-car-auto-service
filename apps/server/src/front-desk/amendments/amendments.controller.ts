import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AmendVehicleRequestSchema,
  AmendVisitRequestSchema,
  ErrorResponseSchema,
  VehicleViewSchema,
  VisitDetailViewSchema,
  type VehicleView,
  type VisitDetailView,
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
import { VehicleAmendmentsService } from './vehicle-amendments.service.js';
import { VisitAmendmentsService } from './visit-amendments.service.js';

class AmendVehicleDto extends createZodDto(AmendVehicleRequestSchema) {}
class AmendVisitDto extends createZodDto(AmendVisitRequestSchema) {}
class VisitDetailViewDto extends createZodDto(VisitDetailViewSchema) {}
class VehicleViewDto extends createZodDto(VehicleViewSchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('front-desk')
@Controller()
export class AmendmentsController {
  constructor(
    private readonly vehicleAmendments: VehicleAmendmentsService,
    private readonly visitAmendments: VisitAmendmentsService,
  ) {}

  @Post('vehicles/:id/amendments')
  @HttpCode(200)
  @RequirePermissions('vehicle.amend_delivered')
  @ApiOperation({ operationId: 'amendVehicle', summary: 'Correct a delivered vehicle' })
  @ApiResponse({ status: 200, type: VehicleViewDto })
  @ApiResponse({ status: 400, type: ErrorDto, description: 'no_change' })
  @ApiResponse({
    status: 409,
    type: ErrorDto,
    description: 'version_conflict, vehicle_not_delivered, vin_taken',
  })
  amendVehicle(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AmendVehicleDto,
  ): Promise<VehicleView> {
    return this.vehicleAmendments.amend(tx, actor, id, body);
  }

  @Post('visits/:id/amendments')
  @HttpCode(200)
  @RequirePermissions('visit.amend_closed')
  @RequireActiveLocation()
  @ApiOperation({ operationId: 'amendVisit', summary: 'Correct a closed visit' })
  @ApiResponse({ status: 200, type: VisitDetailViewDto })
  @ApiResponse({ status: 400, type: ErrorDto, description: 'no_change, or a validation error' })
  @ApiResponse({ status: 403, type: ErrorDto, description: 'missing permission or wrong_location' })
  @ApiResponse({ status: 404, type: ErrorDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'visit_not_closed, version_conflict' })
  amendVisit(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AmendVisitDto,
  ): Promise<VisitDetailView> {
    return this.visitAmendments.amend(tx, actor, id, body);
  }
}
