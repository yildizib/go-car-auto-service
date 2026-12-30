import { describe, expect, it } from 'vitest';
import { SystemHealthSchema } from './system-health.js';

const meter = { freeBytes: 50, totalBytes: 100, freePercent: 50 };
const sample = {
  state: 'ok',
  since: '2027-01-10T01:00:00.000Z',
  generatedAt: '2027-01-10T02:00:00.000Z',
  dump: { lastOkAt: '2027-01-10T01:30:00.000Z', ageHours: 0.5, bytes: 1024 },
  offsite: { enabled: true, lastOkAt: null, ageHours: null, lastError: null },
  disk: { backup: meter, media: meter, data: meter },
};

describe('SystemHealthSchema', () => {
  it('parses a full sample', () => {
    expect(SystemHealthSchema.safeParse(sample).success).toBe(true);
  });

  it('rejects a negative freeBytes and an unknown state', () => {
    const bad = { ...sample, disk: { ...sample.disk, data: { ...meter, freeBytes: -1 } } };
    expect(SystemHealthSchema.safeParse(bad).success).toBe(false);
    expect(SystemHealthSchema.safeParse({ ...sample, state: 'broken' }).success).toBe(false);
  });
});
