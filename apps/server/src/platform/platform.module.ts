import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { SessionRepository } from '../auth/sessions/session.repository.js';
import { PlatformAuthController } from './auth/platform-auth.controller.js';
import { PlatformAuthGuard } from './auth/platform-auth.guard.js';
import { PlatformAuthService } from './auth/platform-auth.service.js';

@Module({
  controllers: [PlatformAuthController],
  providers: [
    PlatformAuthService,
    SessionRepository,
    { provide: APP_GUARD, useClass: PlatformAuthGuard },
  ],
  exports: [PlatformAuthService],
})
export class PlatformModule {}
