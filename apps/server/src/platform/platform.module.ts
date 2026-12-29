import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { SessionRepository } from '../auth/sessions/session.repository.js';
import { PlatformAuthController } from './auth/platform-auth.controller.js';
import { PlatformAuthGuard } from './auth/platform-auth.guard.js';
import { PlatformAuthService } from './auth/platform-auth.service.js';
import { TenantsController } from './tenants/tenants.controller.js';
import { TenantsService } from './tenants/tenants.service.js';

@Module({
  controllers: [PlatformAuthController, TenantsController],
  providers: [
    PlatformAuthService,
    TenantsService,
    SessionRepository,
    { provide: APP_GUARD, useClass: PlatformAuthGuard },
  ],
  exports: [PlatformAuthService],
})
export class PlatformModule {}
