import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  hashToken,
  newToken,
  verifyPassword,
} from "../src/domain/platform-auth/crypto";
import { matchTotp, totp } from "../src/domain/platform-auth/totp";
describe("platform authentication primitives", () => {
  it("matches RFC 6238 SHA1 vectors and prevents step reuse", () => {
    const key = Buffer.from("12345678901234567890");
    expect(totp(key, 1n)).toBe("287082");
    expect(matchTotp(key, "287082", 59000, null)).toBe(1n);
    expect(matchTotp(key, "287082", 59000, 1n)).toBeNull();
    expect(matchTotp(key, "bad", 59000, null)).toBeNull();
    expect(matchTotp(key, "287082", 120000, null)).toBeNull();
  });
  it("hashes passwords with salt and verifies only the expected password", async () => {
    const a = await hashPassword("correct");
    const b = await hashPassword("correct");
    expect(a).not.toBe(b);
    expect(await verifyPassword("correct", a)).toBe(true);
    expect(await verifyPassword("incorrect", a)).toBe(false);
    expect(await verifyPassword("x", "bad")).toBe(false);
  });
  it("encrypts MFA secrets with authenticated encryption and hashes random tokens", () => {
    const key = Buffer.alloc(32, 1),
      secret = Buffer.alloc(20, 2);
    const data = encryptSecret(secret, key);
    expect(decryptSecret(data.ciphertext, data.nonce, data.tag, key)).toEqual(
      secret,
    );
    expect(() =>
      decryptSecret(data.ciphertext, data.nonce, data.tag, Buffer.alloc(32, 3)),
    ).toThrow();
    expect(() => encryptSecret(secret, Buffer.alloc(1))).toThrow();
    const a = newToken(),
      b = newToken();
    expect(a).not.toBe(b);
    expect(hashToken(a)).not.toBe(a);
  });
});
