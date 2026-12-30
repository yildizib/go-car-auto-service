import { Module } from '@nestjs/common';
import { StaffAuthModule } from '../../auth/staff/auth.module.js';
import { HistoryModule } from '../history/history.module.js';
import { VehiclesService } from '../vehicles/vehicles.service.js';
import { AmendmentsController } from './amendments.controller.js';
import { VehicleAmendmentsService } from './vehicle-amendments.service.js';

/** Corrections of delivered vehicles and closed visits, always with a reason and a before/after record. */
@Module({
  imports: [StaffAuthModule, HistoryModule],
  controllers: [AmendmentsController],
  providers: [VehiclesService, VehicleAmendmentsService],
})
export class AmendmentsModule {}
