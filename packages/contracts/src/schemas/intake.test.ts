import { describe, expect, it } from 'vitest';
import { CaptureItemSchema, CreateCapturesRequestSchema, ScanResponseSchema } from './intake.js';

const LINK = '11111111-1111-4111-8111-111111111111';

const base = {
  field: 'plate',
  decision: 'confirmed',
  ocrCandidate: '34ABC123',
  confirmedValue: '34ABC123',
  mediaLinkId: LINK,
} as const;

describe('intake contracts', () => {
  it('parses a scan response', () => {
    expect(
      ScanResponseSchema.safeParse({ available: true, candidate: '34ABC123', confidence: 0.9 })
        .success,
    ).toBe(true);
    expect(
      ScanResponseSchema.safeParse({ available: false, candidate: null, confidence: null }).success,
    ).toBe(true);
  });

  it('rejects manual with a candidate', () => {
    expect(CaptureItemSchema.safeParse({ ...base, decision: 'manual' }).success).toBe(false);
    expect(
      CaptureItemSchema.safeParse({ ...base, decision: 'manual', ocrCandidate: null }).success,
    ).toBe(true);
  });

  it('rejects confirmed when candidate differs', () => {
    expect(CaptureItemSchema.safeParse({ ...base, confirmedValue: '34ABC124' }).success).toBe(
      false,
    );
    expect(CaptureItemSchema.safeParse({ ...base, ocrCandidate: null }).success).toBe(false);
  });

  it('rejects corrected when candidate equals confirmed', () => {
    expect(CaptureItemSchema.safeParse({ ...base, decision: 'corrected' }).success).toBe(false);
    expect(
      CaptureItemSchema.safeParse({ ...base, decision: 'corrected', confirmedValue: '34ABC124' })
        .success,
    ).toBe(true);
    expect(
      CaptureItemSchema.safeParse({ ...base, decision: 'corrected', ocrCandidate: null }).success,
    ).toBe(false);
  });

  it('rejects duplicate fields and more than three', () => {
    expect(CreateCapturesRequestSchema.safeParse({ captures: [base, base] }).success).toBe(false);
    expect(CreateCapturesRequestSchema.safeParse({ captures: [] }).success).toBe(false);
    const other = (field: 'vin' | 'odometer') => ({ ...base, field });
    expect(
      CreateCapturesRequestSchema.safeParse({ captures: [base, other('vin'), other('odometer')] })
        .success,
    ).toBe(true);
    expect(
      CreateCapturesRequestSchema.safeParse({
        captures: [base, other('vin'), other('odometer'), base],
      }).success,
    ).toBe(false);
  });

  it('trims confirmedValue and bounds it to 1-64 characters', () => {
    const r = CaptureItemSchema.safeParse({
      ...base,
      decision: 'manual',
      ocrCandidate: null,
      confirmedValue: '  34ABC123 ',
    });
    expect(r.success && r.data.confirmedValue).toBe('34ABC123');
    expect(CaptureItemSchema.safeParse({ ...base, confirmedValue: '   ' }).success).toBe(false);
    expect(
      CaptureItemSchema.safeParse({
        ...base,
        decision: 'manual',
        ocrCandidate: null,
        confirmedValue: 'A'.repeat(65),
      }).success,
    ).toBe(false);
  });
});
