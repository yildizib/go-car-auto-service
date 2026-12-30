import { Module } from '@nestjs/common';
import { StaffAuthModule } from '../auth/staff/auth.module.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { HistoryModule } from '../front-desk/history/history.module.js';
import { MediaController } from './media.controller.js';
import { MediaService } from './media.service.js';
import { LocalDiskStorage } from './storage/local-disk.storage.js';
import { STORAGE_PORT } from './storage/storage.port.js';

@Module({
  imports: [StaffAuthModule, HistoryModule],
  controllers: [MediaController],
  providers: [
    MediaService,
    {
      provide: STORAGE_PORT,
      inject: [ENV],
      useFactory: (env: Env) => new LocalDiskStorage(env.MEDIA_ROOT),
    },
  ],
})
export class MediaModule {}
