import { createHmac, timingSafeEqual } from "node:crypto";

/** Six digit RFC 6238 SHA-1 TOTP, 30 second steps. */
export function totp(secret: Buffer, counter: bigint): string {
  if (counter < 0n || counter > 0xffffffffffffffffn)
    throw new Error("Invalid counter");
  const input = Buffer.alloc(8);
  input.writeBigUInt64BE(counter);
  const hash = createHmac("sha1", secret).update(input).digest();
  const offset = hash[hash.length - 1] & 15;
  return ((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000)
    .toString()
    .padStart(6, "0");
}

/** Return the newest matching step only; callers must atomically persist it. */
export function matchTotp(
  secret: Buffer,
  code: string,
  nowMs: number,
  lastStep: bigint | null,
): bigint | null {
  if (!/^\d{6}$/.test(code) || !Number.isSafeInteger(nowMs) || nowMs < 0)
    return null;
  const current = BigInt(Math.floor(nowMs / 30000));
  let accepted: bigint | null = null;
  for (const delta of [-1n, 0n, 1n]) {
    const step = current + delta;
    if (step < 0n) continue;
    const equal = timingSafeEqual(
      Buffer.from(totp(secret, step)),
      Buffer.from(code),
    );
    if (
      equal &&
      (lastStep === null || step > lastStep) &&
      (accepted === null || step > accepted)
    )
      accepted = step;
  }
  return accepted;
}
