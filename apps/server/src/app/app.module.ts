import { Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { ZodValidationPipe } from 'nestjs-zod';
import { AuditModule } from '../audit/audit.module.js';
import { AccessDeniedFilter } from '../auth/staff/access-denied.filter.js';
import { StaffAuthModule } from '../auth/staff/auth.module.js';
import { ConfigModule } from '../config/config.module.js';
import { DbModule } from '../db/db.module.js';
import { FrontDeskModule } from '../front-desk/front-desk.module.js';
import { HealthModule } from '../health/health.module.js';
import { MediaModule } from '../media/media.module.js';
import { OcrModule } from '../ocr/ocr.module.js';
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
    OcrModule,
    PlatformModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_FILTER, useClass: AccessDeniedFilter },
  ],
})
export class AppModule {}
