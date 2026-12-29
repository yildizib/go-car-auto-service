import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

describe('loadEnv', () => {
  it('applies defaults', () => {
    const env = loadEnv({ DATABASE_URL: 'postgres://x' });
    expect(env.PORT).toBe(3000);
    expect(env.APP_VERSION).toBe('0.0.0');
    expect(env.OCR_URL).toBe('http://ocr:8000');
  });

  it('names missing keys', () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });
});
