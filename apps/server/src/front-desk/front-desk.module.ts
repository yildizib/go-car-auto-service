import { Module } from '@nestjs/common';
import { StaffAuthModule } from '../auth/staff/auth.module.js';
import { AppointmentsController } from './appointments/appointments.controller.js';
import { AppointmentsService } from './appointments/appointments.service.js';
import { HistoryController } from './history/history.controller.js';
import { HistoryService } from './history/history.service.js';
import { HistoryReader } from './history/history.reader.js';
import { VisitsController } from './visits/visits.controller.js';
import { VisitsService } from './visits/visits.service.js';
import { HistoryWriter } from './history/history.writer.js';
import { CustomersController } from './customers/customers.controller.js';
import { CustomersService } from './customers/customers.service.js';
import { VehiclesController } from './vehicles/vehicles.controller.js';
import { VehiclesService } from './vehicles/vehicles.service.js';

@Module({
  imports: [StaffAuthModule],
  controllers: [
    CustomersController,
    VehiclesController,
    AppointmentsController,
    VisitsController,
    HistoryController,
  ],
  providers: [
    CustomersService,
    VehiclesService,
    AppointmentsService,
    VisitsService,
    HistoryWriter,
    HistoryReader,
    HistoryService,
  ],
})
export class FrontDeskModule {}
