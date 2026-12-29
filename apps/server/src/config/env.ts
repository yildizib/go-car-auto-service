export interface Env {
  DATABASE_URL: string;
  PORT: number;
  APP_VERSION: string;
  OCR_URL: string;
}

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const missing = ['DATABASE_URL'].filter((key) => !source[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  const port = Number(source.PORT ?? 3000);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`PORT must be a positive integer, got "${source.PORT}"`);
  }
  return {
    DATABASE_URL: source.DATABASE_URL!,
    PORT: port,
    APP_VERSION: source.APP_VERSION || '0.0.0',
    OCR_URL: source.OCR_URL || 'http://ocr:8000',
  };
}
