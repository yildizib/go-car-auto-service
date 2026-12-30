import { Module } from '@nestjs/common';
import { StaffAuthModule } from '../auth/staff/auth.module.js';
import { HistoryModule } from '../front-desk/history/history.module.js';
import { OperationsController } from './operations/operations.controller.js';
import { OperationsService } from './operations/operations.service.js';
import { TemplatesController } from './templates/templates.controller.js';
import { TemplatesService } from './templates/templates.service.js';

@Module({
  imports: [StaffAuthModule, HistoryModule],
  controllers: [TemplatesController, OperationsController],
  providers: [TemplatesService, OperationsService],
})
export class ServiceWorkModule {}
