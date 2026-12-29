import { describe, expect, it } from 'vitest';
import { HealthResponseSchema } from '../index.js';

describe('HealthResponseSchema', () => {
  it('accepts a healthy response', () => {
    expect(HealthResponseSchema.parse({ status: 'ok', db: 'up', version: '0.1.0' })).toEqual({
      status: 'ok',
      db: 'up',
      version: '0.1.0',
    });
  });

  it('rejects an unknown db state', () => {
    expect(() => HealthResponseSchema.parse({ status: 'ok', db: 'maybe' })).toThrow();
  });
});
