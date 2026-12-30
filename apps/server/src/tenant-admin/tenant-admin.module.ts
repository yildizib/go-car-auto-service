import { Module } from '@nestjs/common';
import { StaffAuthModule } from '../auth/staff/auth.module.js';
import { AdminGuardService } from './admin-guard.service.js';
import { LocationsController } from './locations/locations.controller.js';
import { LocationsService } from './locations/locations.service.js';
import { RolesController } from './roles/roles.controller.js';
import { RolesService } from './roles/roles.service.js';
import { UsersController } from './users/users.controller.js';
import { UsersService } from './users/users.service.js';

@Module({
  imports: [StaffAuthModule],
  controllers: [UsersController, RolesController, LocationsController],
  providers: [AdminGuardService, UsersService, RolesService, LocationsService],
  exports: [UsersService, LocationsService],
})
export class TenantAdminModule {}
