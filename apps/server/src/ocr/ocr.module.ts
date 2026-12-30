import { Module } from '@nestjs/common';
import { StaffAuthModule } from '../auth/staff/auth.module.js';
import { IntakeScanController } from './intake-scan.controller.js';
import { IntakeScanService } from './intake-scan.service.js';
import { OcrClient } from './ocr-client.js';

@Module({
  imports: [StaffAuthModule],
  controllers: [IntakeScanController],
  providers: [OcrClient, IntakeScanService],
  exports: [OcrClient],
})
export class OcrModule {}
