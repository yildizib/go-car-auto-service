import { describe, expect, it } from 'vitest';
import { HomeSummarySchema } from './home.js';

const id = '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b';
const visit = {
  id,
  locationId: id,
  customerName: 'Ayşe Yılmaz',
  plate: '34 ABC 123',
  odometerKm: null,
  openedAt: '2026-12-30T09:00:00.000Z',
};

describe('HomeSummary', () => {
  it('accepts an empty summary and a partial one', () => {
    expect(HomeSummarySchema.safeParse({}).success).toBe(true);
    expect(
      HomeSummarySchema.safeParse({ openVisitsHere: { count: 1, items: [visit] } }).success,
    ).toBe(true);
    expect(HomeSummarySchema.safeParse({ registry: { customers: 3 } }).success).toBe(true);
  });
  it('rejects a negative count and a null section', () => {
    expect(HomeSummarySchema.safeParse({ openVisitsTenant: { count: -1 } }).success).toBe(false);
    expect(HomeSummarySchema.safeParse({ openVisitsTenant: null }).success).toBe(false);
  });
  it('rejects more than five items', () => {
    const items = Array.from({ length: 6 }, () => visit);
    expect(HomeSummarySchema.safeParse({ openVisitsHere: { count: 6, items } }).success).toBe(
      false,
    );
  });
});
