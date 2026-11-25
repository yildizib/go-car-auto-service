import { readPlatformConfig } from "../src/config";

describe("platform authentication configuration", () => {
  const tenant = "postgres://tenant:tenant-password@db/app";
  const staff = "postgres://staff:staff-password@db/app";
  const valid = {
    PLATFORM_AUTH_DATABASE_URL: "postgres://platform:platform-password@db/app",
    PLATFORM_MFA_KEY: Buffer.alloc(32, 1).toString("base64"),
    PLATFORM_RATE_HMAC_KEY: Buffer.alloc(32, 2).toString("base64"),
  };
  it("defaults to no trusted proxies with distinct credentials and keys", () => {
    expect(readPlatformConfig(valid, tenant, staff)).toMatchObject({
      role: "platform",
      trustedProxies: "",
    });
  });
  it("rejects missing, shared or malformed authentication configuration", () => {
    for (const override of [
      { PLATFORM_AUTH_DATABASE_URL: "" },
      { PLATFORM_AUTH_DATABASE_URL: tenant },
      {
        PLATFORM_AUTH_DATABASE_URL: "postgres://platform:staff-password@db/app",
      },
      { PLATFORM_MFA_KEY: "invalid" },
      { PLATFORM_RATE_HMAC_KEY: valid.PLATFORM_MFA_KEY },
    ]) {
      expect(() =>
        readPlatformConfig({ ...valid, ...override }, tenant, staff),
      ).toThrow();
    }
  });
});
