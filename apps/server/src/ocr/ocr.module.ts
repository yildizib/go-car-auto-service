import { Module } from '@nestjs/common';
import { OcrClient } from './ocr-client.js';

@Module({ providers: [OcrClient], exports: [OcrClient] })
export class OcrModule {}
