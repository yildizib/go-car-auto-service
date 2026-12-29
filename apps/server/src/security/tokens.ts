import { createHash, randomBytes } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';

export type Audience = 'ge-staff' | 'ge-platform';
const CHALLENGE_AUDIENCE = 'ge-platform-mfa';
const ACCESS_TTL_SECONDS = 15 * 60;
const CHALLENGE_TTL_SECONDS = 5 * 60;

export interface AccessClaims {
  sub: string;
  sid: string;
  tid?: string;
  mid?: string;
  lid?: string;
  /** The user must change a temporary password before anything else. */
  pwd?: true;
}

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Opaque refresh token; only its hash is stored. */
export function newRefreshToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashRefreshToken(token) };
}

const key = (secret: string) => new TextEncoder().encode(secret);

async function sign(
  payload: Record<string, unknown>,
  subject: string,
  audience: string,
  secret: string,
  ttlSeconds: number,
  now: Date,
): Promise<string> {
  const issuedAt = Math.floor(now.getTime() / 1000);
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(subject)
    .setAudience(audience)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + ttlSeconds)
    .sign(key(secret));
}

async function verify(token: string, audience: string, secret: string) {
  const { payload } = await jwtVerify(token, key(secret), { audience, algorithms: ['HS256'] });
  if (typeof payload.sub !== 'string') throw new Error('token has no subject');
  return payload;
}

export function signAccess(
  claims: AccessClaims,
  audience: Audience,
  secret: string,
  now: Date = new Date(),
): Promise<string> {
  const { sub, ...rest } = claims;
  return sign(rest, sub, audience, secret, ACCESS_TTL_SECONDS, now);
}

export async function verifyAccess(
  token: string,
  audience: Audience,
  secret: string,
): Promise<AccessClaims> {
  const p = await verify(token, audience, secret);
  if (typeof p.sid !== 'string') throw new Error('token has no session');
  const claims: AccessClaims = { sub: p.sub!, sid: p.sid };
  if (typeof p.tid === 'string') claims.tid = p.tid;
  if (typeof p.mid === 'string') claims.mid = p.mid;
  if (typeof p.lid === 'string') claims.lid = p.lid;
  if (p.pwd === true) claims.pwd = true;
  return claims;
}

/** Five-minute proof that a platform admin passed the password step; never an access token. */
export function signChallenge(
  userId: string,
  secret: string,
  now: Date = new Date(),
): Promise<string> {
  return sign({}, userId, CHALLENGE_AUDIENCE, secret, CHALLENGE_TTL_SECONDS, now);
}

export async function verifyChallenge(token: string, secret: string): Promise<{ sub: string }> {
  const p = await verify(token, CHALLENGE_AUDIENCE, secret);
  return { sub: p.sub! };
}
