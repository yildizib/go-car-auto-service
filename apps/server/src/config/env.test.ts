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
    expect(env.MEDIA_ROOT).toBe('./.data/media');
    expect(env.MEDIA_MAX_BYTES).toBe(10485760);
    expect(env.STATUS_DIR).toBe('/backup');
    expect(loadEnv({ ...GOOD, STATUS_DIR: '/x' }).STATUS_DIR).toBe('/x');
  });

  it('reads media settings and rejects an invalid size limit', () => {
    const env = loadEnv({ ...GOOD, MEDIA_ROOT: '/data/media', MEDIA_MAX_BYTES: '2048' });
    expect(env.MEDIA_ROOT).toBe('/data/media');
    expect(env.MEDIA_MAX_BYTES).toBe(2048);
    for (const bad of ['0', '-5', 'abc', '1.5']) {
      expect(() => loadEnv({ ...GOOD, MEDIA_MAX_BYTES: bad })).toThrow(/MEDIA_MAX_BYTES/);
    }
  });

  it('enables OCR by default and only the string "false" disables it', () => {
    expect(loadEnv(GOOD).OCR_ENABLED).toBe(true);
    expect(loadEnv({ ...GOOD, OCR_ENABLED: 'false' }).OCR_ENABLED).toBe(false);
    expect(loadEnv({ ...GOOD, OCR_ENABLED: '0' }).OCR_ENABLED).toBe(true);
    expect(loadEnv(GOOD).OCR_TIMEOUT_MS).toBe(8000);
  });

  it('requires OCR_TIMEOUT_MS to be a positive integer', () => {
    expect(loadEnv({ ...GOOD, OCR_TIMEOUT_MS: '2500' }).OCR_TIMEOUT_MS).toBe(2500);
    for (const bad of ['0', '-1', 'abc', '1.5']) {
      expect(() => loadEnv({ ...GOOD, OCR_TIMEOUT_MS: bad })).toThrow(/OCR_TIMEOUT_MS/);
    }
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
