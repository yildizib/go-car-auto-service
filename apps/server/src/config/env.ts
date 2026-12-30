export interface Env {
  DATABASE_URL: string;
  PORT: number;
  APP_VERSION: string;
  OCR_URL: string;
  /** Scanning is on unless this is explicitly the string "false". */
  OCR_ENABLED: boolean;
  /** Longest wait for the OCR service in milliseconds. */
  OCR_TIMEOUT_MS: number;
  JWT_SECRET: string;
  PLATFORM_JWT_SECRET: string;
  /** 64 hex characters (32 bytes) for AES-256-GCM sealing of TOTP secrets. */
  TOTP_ENCRYPTION_KEY: string;
  /** Cookies get the Secure flag unless this is explicitly the string "false". */
  COOKIE_SECURE: boolean;
  /** Directory (inside the container) where media files are written; a bind mount of MEDIA_PATH. */
  MEDIA_ROOT: string;
  /** Largest accepted upload in bytes. */
  MEDIA_MAX_BYTES: number;
  /** Directory holding the backup jobs' status files; a read-only mount of the backup folder. */
  STATUS_DIR: string;
}

const REQUIRED = [
  'DATABASE_URL',
  'JWT_SECRET',
  'PLATFORM_JWT_SECRET',
  'TOTP_ENCRYPTION_KEY',
] as const;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const missing = REQUIRED.filter((key) => !source[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  const port = Number(source.PORT ?? 3000);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`PORT must be a positive integer, got "${source.PORT}"`);
  }
  for (const key of ['JWT_SECRET', 'PLATFORM_JWT_SECRET'] as const) {
    if (source[key]!.length < 32) throw new Error(`${key} must be at least 32 characters`);
  }
  if (source.JWT_SECRET === source.PLATFORM_JWT_SECRET) {
    throw new Error('JWT_SECRET and PLATFORM_JWT_SECRET must differ');
  }
  if (!/^[0-9a-fA-F]{64}$/.test(source.TOTP_ENCRYPTION_KEY!)) {
    throw new Error('TOTP_ENCRYPTION_KEY must be 64 hex characters (openssl rand -hex 32)');
  }
  const mediaMax = Number(source.MEDIA_MAX_BYTES ?? 10485760);
  if (!Number.isInteger(mediaMax) || mediaMax <= 0) {
    throw new Error(`MEDIA_MAX_BYTES must be a positive integer, got "${source.MEDIA_MAX_BYTES}"`);
  }
  const ocrTimeout = Number(source.OCR_TIMEOUT_MS ?? 8000);
  if (!Number.isInteger(ocrTimeout) || ocrTimeout <= 0) {
    throw new Error(`OCR_TIMEOUT_MS must be a positive integer, got "${source.OCR_TIMEOUT_MS}"`);
  }
  return {
    DATABASE_URL: source.DATABASE_URL!,
    PORT: port,
    APP_VERSION: source.APP_VERSION || '0.0.0',
    OCR_URL: source.OCR_URL || 'http://ocr:8000',
    OCR_ENABLED: source.OCR_ENABLED !== 'false',
    OCR_TIMEOUT_MS: ocrTimeout,
    JWT_SECRET: source.JWT_SECRET!,
    PLATFORM_JWT_SECRET: source.PLATFORM_JWT_SECRET!,
    TOTP_ENCRYPTION_KEY: source.TOTP_ENCRYPTION_KEY!,
    COOKIE_SECURE: source.COOKIE_SECURE !== 'false',
    MEDIA_ROOT: source.MEDIA_ROOT || './.data/media',
    MEDIA_MAX_BYTES: mediaMax,
    STATUS_DIR: source.STATUS_DIR || '/backup',
  };
}
