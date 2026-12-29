import { describe, expect, it } from 'vitest';
import { PlatformTotpRequestSchema } from './platform.js';

describe('platform sign-in contracts', () => {
  it('accepts only a six-digit code', () => {
    const challengeToken = 'x';
    expect(PlatformTotpRequestSchema.safeParse({ challengeToken, code: '012345' }).success).toBe(
      true,
    );
    for (const code of ['12345', '1234567', 'abcdef', '12 456'])
      expect(PlatformTotpRequestSchema.safeParse({ challengeToken, code }).success).toBe(false);
  });
});
