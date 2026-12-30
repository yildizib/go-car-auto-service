import { describe, expect, it } from 'vitest';
import { StartSupportSessionRequestSchema } from './support.js';

const tenantId = '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b';
const parse = (o: object) => StartSupportSessionRequestSchema.safeParse({ tenantId, ...o });

describe('StartSupportSessionRequest', () => {
  it('bounds the reason to 10-500 characters after trimming', () => {
    expect(parse({ reason: 'x'.repeat(9) }).success).toBe(false);
    expect(parse({ reason: '   ' + 'x'.repeat(9) + '   ' }).success).toBe(false);
    expect(parse({ reason: 'x'.repeat(10) }).success).toBe(true);
    expect(parse({ reason: 'x'.repeat(500) }).success).toBe(true);
    expect(parse({ reason: 'x'.repeat(501) }).success).toBe(false);
  });
  it('bounds the duration to 5-240 minutes and defaults to 60', () => {
    const reason = 'customer cannot sign in';
    expect(parse({ reason, durationMinutes: 4 }).success).toBe(false);
    expect(parse({ reason, durationMinutes: 241 }).success).toBe(false);
    expect(parse({ reason, durationMinutes: 5 }).success).toBe(true);
    expect(parse({ reason, durationMinutes: 240 }).success).toBe(true);
    const ok = parse({ reason });
    expect(ok.success && ok.data.durationMinutes).toBe(60);
  });
  it('rejects a non-uuid tenant', () => {
    expect(
      StartSupportSessionRequestSchema.safeParse({ tenantId: 'x', reason: 'x'.repeat(10) }).success,
    ).toBe(false);
  });
});
