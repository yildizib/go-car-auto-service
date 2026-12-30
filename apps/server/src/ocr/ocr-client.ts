import type { IntakeField, ScanResponse } from '@ge/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';

const UNAVAILABLE: ScanResponse = { available: false, candidate: null, confidence: null };

const OcrAnswerSchema = z.object({
  candidate: z.string().nullable(),
  confidence: z.number().min(0).max(1).nullable(),
});

export type OcrSettings = Pick<Env, 'OCR_URL' | 'OCR_ENABLED' | 'OCR_TIMEOUT_MS'>;

/**
 * Sends one image to the internal OCR service. Every OCR-side problem (off,
 * unreachable, slow, erroring, malformed) becomes `available: false` so the
 * intake wizard can fall back to typing; this client never throws for them.
 */
@Injectable()
export class OcrClient {
  constructor(@Inject(ENV) private readonly env: OcrSettings) {}

  async scan(image: Buffer, field: IntakeField): Promise<ScanResponse> {
    if (!this.env.OCR_ENABLED) return UNAVAILABLE;
    try {
      const form = new FormData();
      form.set('field', field);
      form.set('file', new Blob([new Uint8Array(image)]), 'scan');
      const response = await fetch(new URL('/ocr', this.env.OCR_URL), {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(this.env.OCR_TIMEOUT_MS),
      });
      if (!response.ok) return UNAVAILABLE;
      const parsed = OcrAnswerSchema.safeParse(await response.json());
      if (!parsed.success) return UNAVAILABLE;
      return { available: true, ...parsed.data };
    } catch {
      return UNAVAILABLE;
    }
  }
}
