import { describe, expect, it } from 'vitest';
import { AmendVehicleRequestSchema } from './vehicles.js';

describe('vehicle amendment contract', () => {
  const ok = { plate: ' 34 XYZ 9 ', reason: ' typo ', version: 2 };

  it('trims the plate and the reason', () => {
    const r = AmendVehicleRequestSchema.safeParse(ok);
    expect(r.success && r.data).toMatchObject({ plate: '34 XYZ 9', reason: 'typo' });
  });

  it('needs a reason of 1 to 500 characters', () => {
    for (const reason of ['  ', 'x'.repeat(501), undefined])
      expect(AmendVehicleRequestSchema.safeParse({ ...ok, reason }).success).toBe(false);
    expect(AmendVehicleRequestSchema.safeParse({ ...ok, reason: 'x'.repeat(500) }).success).toBe(
      true,
    );
  });

  it('needs a version and at least one amendable field', () => {
    expect(AmendVehicleRequestSchema.safeParse({ reason: 'r', version: 1 }).success).toBe(false);
    expect(AmendVehicleRequestSchema.safeParse({ plate: 'A', reason: 'r' }).success).toBe(false);
    expect(
      AmendVehicleRequestSchema.safeParse({ vin: null, reason: 'r', version: 1 }).success,
    ).toBe(true);
  });

  it('refuses status changes through this route', () => {
    const r = AmendVehicleRequestSchema.safeParse({ ...ok, status: 'inactive' });
    expect(r.success && 'status' in r.data).toBe(false);
  });
});
