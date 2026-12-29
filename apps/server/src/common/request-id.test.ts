import { describe, expect, it } from 'vitest';
import { generateRequestId } from './request-id.js';

describe('generateRequestId', () => {
  it('keeps a valid UUID from x-request-id', () => {
    const id = '0b4e7c2e-3f0a-4c64-9a52-1d3a6a1f9b10';
    expect(generateRequestId({ 'x-request-id': id })).toBe(id);
  });

  it('replaces missing or malformed ids with a UUID', () => {
    expect(generateRequestId({})).toMatch(/^[0-9a-f-]{36}$/);
    expect(generateRequestId({ 'x-request-id': 'abc; drop' })).toMatch(/^[0-9a-f-]{36}$/);
  });
});
