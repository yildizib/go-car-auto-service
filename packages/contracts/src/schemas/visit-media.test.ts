import { describe, expect, it } from 'vitest';
import {
  MEDIA_ALLOWED_MIME_TYPES,
  MEDIA_MAX_PER_VISIT,
  VisitMediaItemSchema,
  VoidMediaRequestSchema,
} from './visit-media.js';

describe('visit media contracts', () => {
  const item = {
    id: '11111111-1111-4111-8111-111111111111',
    visitId: '22222222-2222-4222-8222-222222222222',
    operationId: null,
    purpose: 'intake',
    mimeType: 'image/jpeg',
    sizeBytes: 1234,
    addedBy: 'Ayşe',
    createdAt: '2027-01-04T10:00:00.000Z',
    voidedAt: null,
  };

  it('parses a media item', () => {
    expect(VisitMediaItemSchema.safeParse(item).success).toBe(true);
    expect(VisitMediaItemSchema.safeParse({ ...item, purpose: 'other' }).success).toBe(false);
  });

  it('trims the void reason and bounds it to 1-500 characters', () => {
    const r = VoidMediaRequestSchema.safeParse({ reason: ' blurry ' });
    expect(r.success && r.data.reason).toBe('blurry');
    expect(VoidMediaRequestSchema.safeParse({ reason: '   ' }).success).toBe(false);
    expect(VoidMediaRequestSchema.safeParse({ reason: 'x'.repeat(501) }).success).toBe(false);
    expect(VoidMediaRequestSchema.safeParse({ reason: 'x'.repeat(500) }).success).toBe(true);
  });

  it('lists exactly the five image types and the per-visit limit', () => {
    expect([...MEDIA_ALLOWED_MIME_TYPES].sort()).toEqual([
      'image/heic',
      'image/heif',
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);
    expect(MEDIA_MAX_PER_VISIT).toBe(50);
  });
});
