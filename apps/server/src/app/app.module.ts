import { Module } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { ZodValidationPipe } from 'nestjs-zod';
import { AuditModule } from '../audit/audit.module.js';
import { StaffAuthModule } from '../auth/staff/auth.module.js';
import { ConfigModule } from '../config/config.module.js';
import { DbModule } from '../db/db.module.js';
import { FrontDeskModule } from '../front-desk/front-desk.module.js';
import { HealthModule } from '../health/health.module.js';
import { MediaModule } from '../media/media.module.js';
import { ServiceWorkModule } from '../service-work/service-work.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { TenantAdminModule } from '../tenant-admin/tenant-admin.module.js';

@Module({
  imports: [
    ConfigModule,
    DbModule,
    AuditModule,
    HealthModule,
    StaffAuthModule,
    TenantAdminModule,
    FrontDeskModule,
    ServiceWorkModule,
    MediaModule,
    PlatformModule,
  ],
  providers: [{ provide: APP_PIPE, useClass: ZodValidationPipe }],
})
export class AppModule {}
