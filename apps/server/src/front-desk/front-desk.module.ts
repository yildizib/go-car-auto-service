import { Module } from '@nestjs/common';
import { StaffAuthModule } from '../auth/staff/auth.module.js';
import { CustomersController } from './customers/customers.controller.js';
import { CustomersService } from './customers/customers.service.js';

@Module({
  imports: [StaffAuthModule],
  controllers: [CustomersController],
  providers: [CustomersService],
})
export class FrontDeskModule {}
