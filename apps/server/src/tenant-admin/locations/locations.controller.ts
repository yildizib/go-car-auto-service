import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CreateLocationRequestSchema,
  ErrorResponseSchema,
  LocationViewSchema,
  UpdateLocationRequestSchema,
  type LocationView,
} from '@ge/contracts';
import { createZodDto } from 'nestjs-zod';
import { CurrentActor, RequirePermissions, Tx, type Actor } from '../../auth/staff/index.js';
import type { Tx as Transaction } from '../../db/tx/tx-runner.js';
import { LocationsService } from './locations.service.js';

class CreateLocationDto extends createZodDto(CreateLocationRequestSchema) {}
class UpdateLocationDto extends createZodDto(UpdateLocationRequestSchema) {}
class LocationViewDto extends createZodDto(LocationViewSchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('tenant-admin')
@RequirePermissions('location.manage')
@Controller('tenant/locations')
export class LocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Get()
  @ApiOperation({ operationId: 'listLocations', summary: 'List the tenant locations' })
  @ApiResponse({ status: 200, type: [LocationViewDto] })
  list(@Tx() tx: Transaction, @CurrentActor() actor: Actor): Promise<LocationView[]> {
    return this.locations.list(tx, actor);
  }

  @Post()
  @ApiOperation({ operationId: 'createLocation', summary: 'Add a location' })
  @ApiResponse({ status: 201, type: LocationViewDto })
  create(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Body() body: CreateLocationDto,
  ): Promise<LocationView> {
    return this.locations.create(tx, actor, body);
  }

  @Patch(':id')
  @ApiOperation({ operationId: 'updateLocation', summary: 'Edit a location' })
  @ApiResponse({ status: 200, type: LocationViewDto })
  @ApiResponse({ status: 404, type: ErrorDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'version_conflict' })
  update(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateLocationDto,
  ): Promise<LocationView> {
    return this.locations.update(tx, actor, id, body);
  }
}
