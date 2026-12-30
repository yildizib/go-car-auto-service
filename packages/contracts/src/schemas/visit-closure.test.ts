import { describe, expect, it } from 'vitest';
import { CancelVisitRequestSchema, CloseVisitRequestSchema } from './visits.js';

describe('visit closure contracts', () => {
  const ok = { version: 1, resultSummary: ' Done ', pickupName: ' Ayşe ' };

  it('accepts a close request and trims text', () => {
    const r = CloseVisitRequestSchema.safeParse(ok);
    expect(r.success && r.data).toMatchObject({ resultSummary: 'Done', pickupName: 'Ayşe' });
  });

  it('rejects blank or oversized close fields and a missing version', () => {
    for (const bad of [
      { ...ok, resultSummary: '  ' },
      { ...ok, resultSummary: 'x'.repeat(4001) },
      { ...ok, pickupName: '  ' },
      { ...ok, pickupName: 'x'.repeat(201) },
      { resultSummary: 'Done', pickupName: 'A' },
    ]) {
      expect(CloseVisitRequestSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('keeps the pending reason optional but not blank or oversized', () => {
    expect(
      CloseVisitRequestSchema.safeParse({ ...ok, pendingItemsReason: 'No time' }).success,
    ).toBe(true);
    expect(CloseVisitRequestSchema.safeParse({ ...ok, pendingItemsReason: ' ' }).success).toBe(
      false,
    );
    expect(
      CloseVisitRequestSchema.safeParse({ ...ok, pendingItemsReason: 'x'.repeat(2001) }).success,
    ).toBe(false);
  });

  it('requires a trimmed cancellation reason of 1 to 2000 characters', () => {
    expect(
      CancelVisitRequestSchema.safeParse({ version: 1, cancellationReason: ' x ' }).success,
    ).toBe(true);
    for (const reason of ['  ', 'x'.repeat(2001)]) {
      expect(
        CancelVisitRequestSchema.safeParse({ version: 1, cancellationReason: reason }).success,
      ).toBe(false);
    }
  });
});
