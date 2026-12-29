import { describe, expect, it } from 'vitest';
import { generateTempPassword } from './temp-password.js';

describe('generateTempPassword', () => {
  it('is 16 URL-safe alphanumeric characters and unique across samples', () => {
    const samples = Array.from({ length: 100 }, generateTempPassword);
    for (const s of samples) expect(s).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(new Set(samples).size).toBe(100);
  });
});
