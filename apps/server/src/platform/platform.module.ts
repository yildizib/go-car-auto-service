import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { SessionRepository } from '../auth/sessions/session.repository.js';
import { PlatformAuthController } from './auth/platform-auth.controller.js';
import { PlatformAuthGuard } from './auth/platform-auth.guard.js';
import { PlatformAuthService } from './auth/platform-auth.service.js';
import { FrontDeskModule } from '../front-desk/front-desk.module.js';
import { TenantAdminModule } from '../tenant-admin/tenant-admin.module.js';
import { SupportReadsController } from './support/support-reads.controller.js';
import { SupportReadService } from './support/support-read.service.js';
import { SupportSessionsController } from './support/support-sessions.controller.js';
import { SupportSessionsService } from './support/support-sessions.service.js';
import { SystemHealthController } from './system-health/system-health.controller.js';
import { SystemHealthService } from './system-health/system-health.service.js';
import { TenantsController } from './tenants/tenants.controller.js';
import { TenantsService } from './tenants/tenants.service.js';

@Module({
  imports: [FrontDeskModule, TenantAdminModule],
  controllers: [
    PlatformAuthController,
    TenantsController,
    SupportSessionsController,
    SupportReadsController,
    SystemHealthController,
  ],
  providers: [
    PlatformAuthService,
    TenantsService,
    SupportSessionsService,
    SupportReadService,
    SystemHealthService,
    SessionRepository,
    { provide: APP_GUARD, useClass: PlatformAuthGuard },
  ],
  exports: [PlatformAuthService],
})
export class PlatformModule {}
