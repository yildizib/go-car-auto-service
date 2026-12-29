/** Valid, obviously fake secrets for tests. Never use outside tests. */
export const TEST_SECRETS = {
  JWT_SECRET: 'test-staff-jwt-secret-0123456789abcdef',
  PLATFORM_JWT_SECRET: 'test-platform-jwt-secret-0123456789ab',
  TOTP_ENCRYPTION_KEY: '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff',
  COOKIE_SECURE: 'false',
} as const;

export function applyTestEnv(databaseUrl: string): void {
  Object.assign(process.env, TEST_SECRETS, { DATABASE_URL: databaseUrl });
}
