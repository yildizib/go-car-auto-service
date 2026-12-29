import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { SessionRepository } from '../sessions/session.repository.js';
import { StaffAuthController } from './auth.controller.js';
import { StaffAuthGuard } from './staff-auth.guard.js';
import { TenantTxInterceptor } from './tenant-tx.interceptor.js';
import { StaffAuthService } from './auth.service.js';
import { SessionViewService } from './session-view.service.js';

@Module({
  controllers: [StaffAuthController],
  providers: [
    StaffAuthService,
    SessionRepository,
    SessionViewService,
    { provide: APP_GUARD, useClass: StaffAuthGuard },
    { provide: APP_INTERCEPTOR, useClass: TenantTxInterceptor },
  ],
  exports: [StaffAuthService, SessionRepository, SessionViewService],
})
export class StaffAuthModule {}
