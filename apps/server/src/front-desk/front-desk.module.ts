import { Module } from '@nestjs/common';
import { StaffAuthModule } from '../auth/staff/auth.module.js';
import { CustomersController } from './customers/customers.controller.js';
import { CustomersService } from './customers/customers.service.js';
import { VehiclesController } from './vehicles/vehicles.controller.js';
import { VehiclesService } from './vehicles/vehicles.service.js';

@Module({
  imports: [StaffAuthModule],
  controllers: [CustomersController, VehiclesController],
  providers: [CustomersService, VehiclesService],
})
export class FrontDeskModule {}
