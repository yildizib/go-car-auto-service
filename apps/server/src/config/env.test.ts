import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const GOOD = {
  DATABASE_URL: 'postgres://x',
  JWT_SECRET: 'j'.repeat(32),
  PLATFORM_JWT_SECRET: 'p'.repeat(32),
  TOTP_ENCRYPTION_KEY: 'ab'.repeat(32),
};

describe('loadEnv', () => {
  it('applies defaults', () => {
    const env = loadEnv(GOOD);
    expect(env.PORT).toBe(3000);
    expect(env.APP_VERSION).toBe('0.0.0');
    expect(env.OCR_URL).toBe('http://ocr:8000');
    expect(env.COOKIE_SECURE).toBe(true);
  });

  it('names every missing key', () => {
    expect(() => loadEnv({})).toThrow(
      /DATABASE_URL.*JWT_SECRET.*PLATFORM_JWT_SECRET.*TOTP_ENCRYPTION_KEY/,
    );
  });

  it('disables secure cookies only for the string "false"', () => {
    expect(loadEnv({ ...GOOD, COOKIE_SECURE: 'false' }).COOKIE_SECURE).toBe(false);
    expect(loadEnv({ ...GOOD, COOKIE_SECURE: 'true' }).COOKIE_SECURE).toBe(true);
    expect(loadEnv({ ...GOOD, COOKIE_SECURE: '0' }).COOKIE_SECURE).toBe(true);
  });

  it('rejects short secrets, a bad encryption key and identical JWT secrets', () => {
    expect(() => loadEnv({ ...GOOD, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
    expect(() => loadEnv({ ...GOOD, TOTP_ENCRYPTION_KEY: 'xyz' })).toThrow(/TOTP_ENCRYPTION_KEY/);
    expect(() => loadEnv({ ...GOOD, PLATFORM_JWT_SECRET: GOOD.JWT_SECRET })).toThrow(/must differ/);
  });
});
