import { describe, expect, it } from 'vitest';
import { otpauthUri, totpCode, verifyTotp } from './totp.js';

// RFC 6238 appendix B, SHA-1 secret; the 6-digit code is the last six digits of the 8-digit one.
const RFC_SECRET = Buffer.from('12345678901234567890', 'ascii');

describe('totp', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1234567890, '005924'],
  ])('matches the RFC 6238 vector at t=%i', (seconds, code) => {
    expect(totpCode(RFC_SECRET, Math.floor(seconds / 30))).toBe(code);
  });

  const now = new Date(1234567890 * 1000);
  const step = Math.floor(1234567890 / 30);

  it('accepts the current, previous and next step and returns the matched step', () => {
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step), now, 0)).toBe(step);
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), now, 0)).toBe(step - 1);
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 1), now, 0)).toBe(step + 1);
  });

  it('rejects a step that is not newer than the last used one (replay)', () => {
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step), now, step)).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), now, step)).toBeNull();
  });

  it('rejects two steps away and anything that is not six digits', () => {
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 2), now, 0)).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 2), now, 0)).toBeNull();
    expect(verifyTotp(RFC_SECRET, '12345', now, 0)).toBeNull();
    expect(verifyTotp(RFC_SECRET, '1234567', now, 0)).toBeNull();
    expect(verifyTotp(RFC_SECRET, 'abcdef', now, 0)).toBeNull();
  });

  it('builds an otpauth URI with a base32 secret', () => {
    const uri = otpauthUri(RFC_SECRET, 'root');
    expect(uri).toBe(
      'otpauth://totp/Go%20Electric:root?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Go%20Electric&algorithm=SHA1&digits=6&period=30',
    );
  });
});
