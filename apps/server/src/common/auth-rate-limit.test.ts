import { describe, expect, it } from 'vitest';
import { authRateLimitMax } from './auth-rate-limit.js';

describe('authRateLimitMax', () => {
  it('defaults to 10', () => {
    expect(authRateLimitMax(undefined)).toBe(10);
    expect(authRateLimitMax('abc')).toBe(10);
    expect(authRateLimitMax('0')).toBe(10);
  });
  it('accepts a positive integer', () => {
    expect(authRateLimitMax('200')).toBe(200);
  });
});
