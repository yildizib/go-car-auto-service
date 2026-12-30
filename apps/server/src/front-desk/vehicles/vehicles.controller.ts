import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CreateVehicleRequestSchema,
  ErrorResponseSchema,
  SearchQuerySchema,
  SetVehicleCustomerRequestSchema,
  UpdateVehicleRequestSchema,
  VehicleSearchResultSchema,
  VehicleViewSchema,
  type VehicleSearchResult,
  type VehicleView,
} from '@ge/contracts';
import { createZodDto } from 'nestjs-zod';
import { CurrentActor, RequirePermissions, Tx, type Actor } from '../../auth/staff/index.js';
import type { Tx as Transaction } from '../../db/tx/tx-runner.js';
import { VehiclesService } from './vehicles.service.js';

class CreateVehicleDto extends createZodDto(CreateVehicleRequestSchema) {}
class UpdateVehicleDto extends createZodDto(UpdateVehicleRequestSchema) {}
class SetVehicleCustomerDto extends createZodDto(SetVehicleCustomerRequestSchema) {}
class VehicleViewDto extends createZodDto(VehicleViewSchema) {}
class VehicleSearchResultDto extends createZodDto(VehicleSearchResultSchema) {}
class SearchQueryDto extends createZodDto(SearchQuerySchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('front-desk')
@Controller('vehicles')
export class VehiclesController {
  constructor(private readonly vehicles: VehiclesService) {}

  @Get()
  @RequirePermissions('vehicle.read')
  @ApiOperation({ operationId: 'searchVehicles', summary: 'Search vehicles (at most 20)' })
  @ApiResponse({ status: 200, type: [VehicleSearchResultDto] })
  search(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Query() query: SearchQueryDto,
  ): Promise<VehicleSearchResult[]> {
    return this.vehicles.search(tx, actor, query.q);
  }

  @Post()
  @RequirePermissions('vehicle.create')
  @ApiOperation({ operationId: 'createVehicle', summary: 'Register a vehicle' })
  @ApiResponse({ status: 201, type: VehicleViewDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'vin_taken' })
  create(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Body() body: CreateVehicleDto,
  ): Promise<VehicleView> {
    return this.vehicles.create(tx, actor, body);
  }

  @Get(':id')
  @RequirePermissions('vehicle.read')
  @ApiOperation({ operationId: 'getVehicle', summary: 'Read a vehicle' })
  @ApiResponse({ status: 200, type: VehicleViewDto })
  @ApiResponse({ status: 404, type: ErrorDto })
  get(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<VehicleView> {
    return this.vehicles.get(tx, actor, id);
  }

  @Patch(':id')
  @RequirePermissions('vehicle.update_open')
  @ApiOperation({ operationId: 'updateVehicle', summary: 'Change a vehicle' })
  @ApiResponse({ status: 200, type: VehicleViewDto })
  @ApiResponse({
    status: 409,
    type: ErrorDto,
    description: 'version_conflict, vin_taken, vehicle_locked, has_open_visit',
  })
  update(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateVehicleDto,
  ): Promise<VehicleView> {
    return this.vehicles.update(tx, actor, id, body);
  }

  @Put(':id/customer')
  @RequirePermissions('vehicle.update_open')
  @ApiOperation({ operationId: 'setVehicleCustomer', summary: 'Change the primary customer' })
  @ApiResponse({ status: 200, type: VehicleViewDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'version_conflict, customer_inactive' })
  setCustomer(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetVehicleCustomerDto,
  ): Promise<VehicleView> {
    return this.vehicles.setCustomer(tx, actor, id, body);
  }
}
