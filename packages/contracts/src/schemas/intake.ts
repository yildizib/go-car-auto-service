import { z } from 'zod';

export const INTAKE_FIELDS = ['plate', 'vin', 'odometer'] as const;
export const IntakeFieldSchema = z.enum(INTAKE_FIELDS).meta({ id: 'IntakeField' });
export type IntakeField = z.infer<typeof IntakeFieldSchema>;

export const CAPTURE_DECISIONS = ['manual', 'confirmed', 'corrected'] as const;
export const CaptureDecisionSchema = z.enum(CAPTURE_DECISIONS).meta({ id: 'CaptureDecision' });
export type CaptureDecision = z.infer<typeof CaptureDecisionSchema>;

export const CAPTURE_VALUE_MAX = 64;
/** A candidate below this confidence is shown as "uncertain". */
export const SCAN_UNCERTAIN_BELOW = 0.6;

export const CAPTURE_ERROR_CODES = [
  'capture_mismatch',
  'asset_invalid',
  'capture_exists',
  'visit_not_open',
  'wrong_location',
] as const;
export type CaptureErrorCode = (typeof CAPTURE_ERROR_CODES)[number];

export const ScanResponseSchema = z
  .object({
    available: z.boolean(),
    candidate: z.string().nullable(),
    confidence: z.number().min(0).max(1).nullable(),
  })
  .meta({ id: 'ScanResponse' });
export type ScanResponse = z.infer<typeof ScanResponseSchema>;

export const CaptureItemSchema = z
  .object({
    field: IntakeFieldSchema,
    decision: CaptureDecisionSchema,
    ocrCandidate: z.string().max(CAPTURE_VALUE_MAX).nullable(),
    confirmedValue: z.string().trim().min(1).max(CAPTURE_VALUE_MAX),
    mediaLinkId: z.uuid().nullable(),
  })
  .refine(
    (item) => {
      if (item.decision === 'manual') return item.ocrCandidate === null;
      if (item.decision === 'confirmed') return item.ocrCandidate === item.confirmedValue;
      return item.ocrCandidate !== null && item.ocrCandidate !== item.confirmedValue;
    },
    { message: 'decision does not match the OCR candidate', path: ['decision'] },
  )
  .meta({ id: 'CaptureItem' });
export type CaptureItem = z.infer<typeof CaptureItemSchema>;

export const CreateCapturesRequestSchema = z
  .object({
    captures: z
      .array(CaptureItemSchema)
      .min(1)
      .max(INTAKE_FIELDS.length)
      .refine((items) => new Set(items.map((item) => item.field)).size === items.length, {
        message: 'one capture per field',
      }),
  })
  .meta({ id: 'CreateCapturesRequest' });
export type CreateCapturesRequest = z.infer<typeof CreateCapturesRequestSchema>;

export const CaptureViewSchema = z
  .object({
    id: z.uuid(),
    field: IntakeFieldSchema,
    decision: CaptureDecisionSchema,
    ocrCandidate: z.string().nullable(),
    confirmedValue: z.string(),
    mediaLinkId: z.uuid().nullable(),
    confirmedAt: z.string(),
  })
  .meta({ id: 'CaptureView' });
export type CaptureView = z.infer<typeof CaptureViewSchema>;

export const CapturesResponseSchema = z
  .object({ items: z.array(CaptureViewSchema) })
  .meta({ id: 'CapturesResponse' });
export type CapturesResponse = z.infer<typeof CapturesResponseSchema>;
