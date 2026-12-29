import { Module } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { ZodValidationPipe } from 'nestjs-zod';
import { ConfigModule } from '../config/config.module.js';
import { DbModule } from '../db/db.module.js';
import { HealthModule } from '../health/health.module.js';

@Module({
  imports: [ConfigModule, DbModule, HealthModule],
  providers: [{ provide: APP_PIPE, useClass: ZodValidationPipe }],
})
export class AppModule {}
