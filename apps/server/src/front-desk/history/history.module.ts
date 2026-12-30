import { Module } from '@nestjs/common';
import { HistoryWriter } from './history.writer.js';

/** The single timeline writer, shared by every module that records business events. */
@Module({ providers: [HistoryWriter], exports: [HistoryWriter] })
export class HistoryModule {}
