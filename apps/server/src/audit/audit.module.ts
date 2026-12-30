import { Global, Module } from '@nestjs/common';
import { AuditViewController } from './audit-view.controller.js';
import { AuditViewService } from './audit-view.service.js';
import { AuditWriter } from './audit.writer.js';

@Global()
@Module({
  controllers: [AuditViewController],
  providers: [AuditWriter, AuditViewService],
  exports: [AuditWriter, AuditViewService],
})
export class AuditModule {}
