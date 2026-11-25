import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
  createHash,
} from "node:crypto";
function scrypt(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCallback(password, salt, 32, options, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  );
}
const options = { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
export function validatePassword(password: string): boolean {
  return (
    typeof password === "string" &&
    Buffer.byteLength(password, "utf8") >= 8 &&
    Buffer.byteLength(password, "utf8") <= 256
  );
}
export async function hashPassword(password: string): Promise<string> {
  if (!validatePassword(password)) throw new Error("Invalid password length");
  const salt = randomBytes(16);
  const key = await scrypt(password, salt);
  return `scrypt$131072$8$1$${salt.toString("base64url")}$${key.toString("base64url")}`;
}
export async function verifyPassword(
  password: string,
  encoded: string,
): Promise<boolean> {
  if (!validatePassword(password)) return false;
  const parts = encoded.split("$");
  if (
    parts.length !== 6 ||
    parts.slice(0, 4).join("$") !== "scrypt$131072$8$1" ||
    !/^[A-Za-z0-9_-]{22}$/.test(parts[4]) ||
    !/^[A-Za-z0-9_-]{43}$/.test(parts[5])
  )
    return false;
  const salt = Buffer.from(parts[4], "base64url"),
    expected = Buffer.from(parts[5], "base64url");
  if (
    salt.length !== 16 ||
    expected.length !== 32 ||
    salt.toString("base64url") !== parts[4] ||
    expected.toString("base64url") !== parts[5]
  )
    return false;
  const actual = await scrypt(password, salt);
  return timingSafeEqual(actual, expected);
}
export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}
export function tokenHash(token: string): string | null {
  if (
    !/^[A-Za-z0-9_-]{43}$/.test(token) ||
    Buffer.from(token, "base64url").toString("base64url") !== token
  )
    return null;
  return createHash("sha256").update(token, "utf8").digest("hex");
}
