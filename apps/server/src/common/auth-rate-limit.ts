/** Sign-in attempts allowed per IP per minute. Only test stacks raise it (AUTH_RATE_LIMIT_MAX). */
export function authRateLimitMax(
  raw: string | undefined = process.env.AUTH_RATE_LIMIT_MAX,
): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : 10;
}
