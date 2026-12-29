import { Module } from '@nestjs/common';
import { SessionRepository } from '../sessions/session.repository.js';
import { StaffAuthController } from './auth.controller.js';
import { StaffAuthService } from './auth.service.js';
import { SessionViewService } from './session-view.service.js';

@Module({
  controllers: [StaffAuthController],
  providers: [StaffAuthService, SessionRepository, SessionViewService],
  exports: [StaffAuthService, SessionRepository, SessionViewService],
})
export class StaffAuthModule {}
