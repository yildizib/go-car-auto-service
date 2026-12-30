import { Module } from '@nestjs/common';
import { StaffAuthModule } from '../auth/staff/auth.module.js';
import { AppointmentsController } from './appointments/appointments.controller.js';
import { AppointmentsService } from './appointments/appointments.service.js';
import { HistoryController } from './history/history.controller.js';
import { HistoryService } from './history/history.service.js';
import { HistoryReader } from './history/history.reader.js';
import { VisitsController } from './visits/visits.controller.js';
import { VisitClosureService } from './visits/visit-closure.service.js';
import { VisitsService } from './visits/visits.service.js';
import { HistoryModule } from './history/history.module.js';
import { CustomersController } from './customers/customers.controller.js';
import { CustomersService } from './customers/customers.service.js';
import { VehiclesController } from './vehicles/vehicles.controller.js';
import { AmendmentsController } from './amendments/amendments.controller.js';
import { VehicleAmendmentsService } from './amendments/vehicle-amendments.service.js';
import { VisitAmendmentsService } from './amendments/visit-amendments.service.js';
import { CapturesController } from './intake-captures/captures.controller.js';
import { CapturesService } from './intake-captures/captures.service.js';
import { HomeController } from './home/home.controller.js';
import { HomeSummaryService } from './home/home-summary.service.js';
import { VehiclesService } from './vehicles/vehicles.service.js';

@Module({
  imports: [StaffAuthModule, HistoryModule],
  controllers: [
    CustomersController,
    VehiclesController,
    AppointmentsController,
    VisitsController,
    HistoryController,
    AmendmentsController,
    CapturesController,
    HomeController,
  ],
  providers: [
    CustomersService,
    VehiclesService,
    AppointmentsService,
    VisitsService,
    VisitClosureService,
    HistoryReader,
    HistoryService,
    VehicleAmendmentsService,
    VisitAmendmentsService,
    CapturesService,
    HomeSummaryService,
  ],
  exports: [VisitsService],
})
export class FrontDeskModule {}
