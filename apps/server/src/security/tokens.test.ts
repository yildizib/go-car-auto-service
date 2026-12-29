import { describe, expect, it } from 'vitest';
import {
  hashRefreshToken,
  newRefreshToken,
  signAccess,
  signChallenge,
  verifyAccess,
  verifyChallenge,
} from './tokens.js';

const STAFF = 'staff-secret-staff-secret-staff-secret';
const PLATFORM = 'platform-secret-platform-secret-platform';
const claims = { sub: 'u1', sid: 's1', tid: 't1', mid: 'm1', lid: 'l1' };

describe('refresh tokens', () => {
  it('generates 32 random bytes as base64url and hashes them with SHA-256', () => {
    const a = newRefreshToken();
    const b = newRefreshToken();
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashRefreshToken(a.token)).toBe(a.hash);
  });
});

describe('access tokens', () => {
  it('round-trips claims for the right audience', async () => {
    const token = await signAccess({ ...claims, pwd: true }, 'ge-staff', STAFF);
    expect(await verifyAccess(token, 'ge-staff', STAFF)).toEqual({ ...claims, pwd: true });
  });

  it('rejects a staff token on the platform audience and secret', async () => {
    const token = await signAccess(claims, 'ge-staff', STAFF);
    await expect(verifyAccess(token, 'ge-platform', PLATFORM)).rejects.toThrow();
    await expect(verifyAccess(token, 'ge-platform', STAFF)).rejects.toThrow();
  });

  it('rejects an expired token (15 minute lifetime)', async () => {
    const issued = new Date(Date.now() - 16 * 60_000);
    const token = await signAccess(claims, 'ge-staff', STAFF, issued);
    await expect(verifyAccess(token, 'ge-staff', STAFF)).rejects.toThrow();
  });

  it('rejects a tampered token', async () => {
    const token = await signAccess(claims, 'ge-staff', STAFF);
    await expect(verifyAccess(`${token}x`, 'ge-staff', STAFF)).rejects.toThrow();
  });

  it('keeps the MFA challenge apart from access tokens', async () => {
    const challenge = await signChallenge('u1', PLATFORM);
    expect(await verifyChallenge(challenge, PLATFORM)).toEqual({ sub: 'u1' });
    await expect(verifyAccess(challenge, 'ge-platform', PLATFORM)).rejects.toThrow();
    const access = await signAccess(claims, 'ge-platform', PLATFORM);
    await expect(verifyChallenge(access, PLATFORM)).rejects.toThrow();
  });
});
