import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AmendVehicleRequestSchema,
  ErrorResponseSchema,
  VehicleViewSchema,
  type VehicleView,
} from '@ge/contracts';
import { createZodDto } from 'nestjs-zod';
import { CurrentActor, RequirePermissions, Tx, type Actor } from '../../auth/staff/index.js';
import type { Tx as Transaction } from '../../db/tx/tx-runner.js';
import { VehicleAmendmentsService } from './vehicle-amendments.service.js';

class AmendVehicleDto extends createZodDto(AmendVehicleRequestSchema) {}
class VehicleViewDto extends createZodDto(VehicleViewSchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('front-desk')
@Controller()
export class AmendmentsController {
  constructor(private readonly vehicleAmendments: VehicleAmendmentsService) {}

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
}
