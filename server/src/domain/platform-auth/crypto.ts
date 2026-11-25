import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}
function derivePassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(
      password,
      salt,
      32,
      { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key as Buffer)),
    ),
  );
}
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derivePassword(password, salt);
  return `scrypt$131072$8$1$${salt.toString("base64url")}$${key.toString("base64url")}`;
}
export async function verifyPassword(
  password: string,
  encoded: string,
): Promise<boolean> {
  const parts = encoded.split("$");
  if (
    parts.length !== 6 ||
    parts[0] !== "scrypt" ||
    parts[1] !== "131072" ||
    parts[2] !== "8" ||
    parts[3] !== "1" ||
    !/^[A-Za-z0-9_-]{22}$/.test(parts[4]) ||
    !/^[A-Za-z0-9_-]{43}$/.test(parts[5])
  ) {
    await derivePassword(password, Buffer.alloc(16));
    return false;
  }
  const salt = Buffer.from(parts[4], "base64url");
  const stored = Buffer.from(parts[5], "base64url");
  if (salt.length !== 16 || stored.length !== 32) {
    await derivePassword(password, Buffer.alloc(16));
    return false;
  }
  return timingSafeEqual(await derivePassword(password, salt), stored);
}
export function encryptSecret(
  secret: Buffer,
  key: Buffer,
): { ciphertext: Buffer; nonce: Buffer; tag: Buffer } {
  if (key.length !== 32 || secret.length < 20)
    throw new Error("Invalid MFA key or secret");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  return {
    ciphertext: Buffer.concat([cipher.update(secret), cipher.final()]),
    nonce,
    tag: cipher.getAuthTag(),
  };
}
export function decryptSecret(
  ciphertext: Buffer,
  nonce: Buffer,
  tag: Buffer,
  key: Buffer,
): Buffer {
  if (key.length !== 32 || nonce.length !== 12 || tag.length !== 16)
    throw new Error("Invalid encrypted MFA secret");
  const decipher = createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}
