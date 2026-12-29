import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AppointmentViewSchema,
  CancelAppointmentRequestSchema,
  CreateAppointmentRequestSchema,
  ErrorResponseSchema,
  ListAppointmentsQuerySchema,
  UpdateAppointmentRequestSchema,
  type AppointmentView,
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
import { AppointmentsService } from './appointments.service.js';

class AppointmentViewDto extends createZodDto(AppointmentViewSchema) {}
class CreateAppointmentDto extends createZodDto(CreateAppointmentRequestSchema) {}
class UpdateAppointmentDto extends createZodDto(UpdateAppointmentRequestSchema) {}
class CancelAppointmentDto extends createZodDto(CancelAppointmentRequestSchema) {}
class ListAppointmentsDto extends createZodDto(ListAppointmentsQuerySchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('front-desk')
@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get()
  @RequirePermissions('appointment.read')
  @ApiOperation({
    operationId: 'listAppointments',
    summary: 'Appointments in a half-open UTC range',
  })
  @ApiResponse({ status: 200, type: [AppointmentViewDto] })
  list(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Query() query: ListAppointmentsDto,
  ): Promise<AppointmentView[]> {
    return this.appointments.list(tx, actor, query);
  }

  @Post()
  @RequirePermissions('appointment.create')
  @RequireActiveLocation()
  @ApiOperation({
    operationId: 'createAppointment',
    summary: 'Book an appointment at the active location',
  })
  @ApiResponse({ status: 201, type: AppointmentViewDto })
  create(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Body() body: CreateAppointmentDto,
  ): Promise<AppointmentView> {
    return this.appointments.create(tx, actor, body);
  }

  @Patch(':id')
  @RequirePermissions('appointment.update')
  @RequireActiveLocation()
  @ApiOperation({ operationId: 'updateAppointment', summary: 'Reschedule or edit an appointment' })
  @ApiResponse({ status: 200, type: AppointmentViewDto })
  @ApiResponse({
    status: 409,
    type: ErrorDto,
    description: 'version_conflict, appointment_not_scheduled',
  })
  update(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateAppointmentDto,
  ): Promise<AppointmentView> {
    return this.appointments.update(tx, actor, id, body);
  }

  @Post(':id/cancel')
  @RequirePermissions('appointment.cancel')
  @RequireActiveLocation()
  @ApiOperation({ operationId: 'cancelAppointment', summary: 'Cancel an appointment' })
  @ApiResponse({ status: 201, type: AppointmentViewDto })
  @ApiResponse({
    status: 409,
    type: ErrorDto,
    description: 'version_conflict, appointment_not_scheduled',
  })
  cancel(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CancelAppointmentDto,
  ): Promise<AppointmentView> {
    return this.appointments.cancel(tx, actor, id, body);
  }
}
