import {
  BadRequestException,
  Injectable,
  PayloadTooLargeException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { IntakeFieldSchema, type ScanResponse } from '@ge/contracts';
import { AuditWriter } from '../audit/audit.writer.js';
import type { Actor } from '../auth/staff/index.js';
import type { Tx } from '../db/tx/tx-runner.js';
import { sniffImageType } from '../media/sniff.js';
import { OcrClient } from './ocr-client.js';

export interface ScanInput {
  field: string | null;
  file: Buffer | null;
  /** The size limit cut the file short; `file` is then not usable. */
  tooLarge: boolean;
}

const SCANNABLE = new Set<string>(['image/jpeg', 'image/png', 'image/webp']);

/** Stateless scan of one intake image: validates it, asks OCR, audits the call without the image or value. */
@Injectable()
export class IntakeScanService {
  constructor(
    private readonly ocr: OcrClient,
    private readonly audit: AuditWriter,
  ) {}

  async scan(tx: Tx, actor: Actor, input: ScanInput): Promise<ScanResponse> {
    const field = IntakeFieldSchema.safeParse(input.field);
    if (!field.success) throw new BadRequestException({ code: 'field_invalid' });
    if (input.tooLarge) throw new PayloadTooLargeException({ code: 'file_too_large' });
    if (!input.file || input.file.length === 0) {
      throw new UnprocessableEntityException({ code: 'file_required' });
    }
    const kind = sniffImageType(input.file.subarray(0, 32));
    if (!kind || !SCANNABLE.has(kind)) {
      throw new UnsupportedMediaTypeException({ code: 'unsupported_media_type' });
    }

    const result = await this.ocr.scan(input.file, field.data);
    await this.audit.write(tx, {
      action: 'ocr.scan',
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      locationId: actor.activeLocationId,
      after: {
        field: field.data,
        available: result.available,
        found: result.candidate !== null,
        confidence: result.confidence,
      },
    });
    return result;
  }
}
