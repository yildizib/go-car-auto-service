import { Module } from '@nestjs/common';
import { StaffAuthModule } from '../auth/staff/auth.module.js';
import { HistoryModule } from '../front-desk/history/history.module.js';
import { TemplatesController } from './templates/templates.controller.js';
import { TemplatesService } from './templates/templates.service.js';

@Module({
  imports: [StaffAuthModule, HistoryModule],
  controllers: [TemplatesController],
  providers: [TemplatesService],
})
export class ServiceWorkModule {}
