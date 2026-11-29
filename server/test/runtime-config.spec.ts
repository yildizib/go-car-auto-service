import { readRuntimeConfig } from "../src/config";

const key = Buffer.alloc(32, 7).toString("base64");

function environment(): NodeJS.ProcessEnv {
  return {
    DATABASE_URL: "postgresql://tenant:tenant-secret@db/go_electric",
    STAFF_AUTH_DATABASE_URL: "postgresql://staff:staff-secret@db/go_electric",
    PLATFORM_AUTH_DATABASE_URL:
      "postgresql://platform:platform-secret@db/go_electric",
    SUPPORT_DATABASE_URL: "postgresql://support:support-secret@db/go_electric",
    SUPPORT_DB_ROLE: "support",
    DIRECTORY_DATABASE_URL:
      "postgresql://directory:directory-secret@db/go_electric",
    DIRECTORY_DB_ROLE: "directory",
    SUPPORT_LIFECYCLE_DATABASE_URL:
      "postgresql://lifecycle:lifecycle-secret@db/go_electric",
    SUPPORT_LIFECYCLE_DB_ROLE: "lifecycle",
    PLATFORM_MFA_KEY: key,
    PLATFORM_RATE_HMAC_KEY: Buffer.alloc(32, 8).toString("base64"),
    PLATFORM_TRUSTED_PROXIES: "127.0.0.1",
  };
}

describe("API runtime configuration", () => {
  it("requires four distinct URL credentials and the configured support role", () => {
    const config = readRuntimeConfig(environment());
    expect(config).toMatchObject({
      port: 3000,
      tenant: { role: "tenant" },
      staff: { role: "staff" },
      platform: { role: "platform" },
      support: { role: "support" },
      directory: { role: "directory" },
      supportLifecycle: { role: "lifecycle" },
      trustedProxies: "127.0.0.1",
    });
    expect(config.platformMfaKey).toEqual(Buffer.alloc(32, 7));
    expect(config.platformRateKey).toEqual(Buffer.alloc(32, 8));
  });

  it.each([
    [
      "missing lifecycle URL",
      (env: NodeJS.ProcessEnv) => delete env.SUPPORT_LIFECYCLE_DATABASE_URL,
    ],
    [
      "missing lifecycle role",
      (env: NodeJS.ProcessEnv) => delete env.SUPPORT_LIFECYCLE_DB_ROLE,
    ],
    [
      "lifecycle role mismatch",
      (env: NodeJS.ProcessEnv) => {
        env.SUPPORT_LIFECYCLE_DB_ROLE = "other";
      },
    ],
    [
      "lifecycle shares directory password",
      (env: NodeJS.ProcessEnv) => {
        env.SUPPORT_LIFECYCLE_DATABASE_URL =
          "postgresql://lifecycle:directory-secret@db/go_electric";
      },
    ],
    [
      "lifecycle shares support identity",
      (env: NodeJS.ProcessEnv) => {
        env.SUPPORT_LIFECYCLE_DB_ROLE = "support";
        env.SUPPORT_LIFECYCLE_DATABASE_URL =
          "postgresql://support:lifecycle-secret@db/go_electric";
      },
    ],
    [
      "lifecycle query overrides credentials",
      (env: NodeJS.ProcessEnv) => {
        env.SUPPORT_LIFECYCLE_DATABASE_URL =
          "postgresql://lifecycle:lifecycle-secret@db/go_electric?user=tenant";
      },
    ],
    [
      "missing directory URL",
      (env: NodeJS.ProcessEnv) => delete env.DIRECTORY_DATABASE_URL,
    ],
    [
      "missing directory role",
      (env: NodeJS.ProcessEnv) => delete env.DIRECTORY_DB_ROLE,
    ],
    [
      "directory role mismatch",
      (env: NodeJS.ProcessEnv) => {
        env.DIRECTORY_DB_ROLE = "wrong";
      },
    ],
    [
      "directory shares support role",
      (env: NodeJS.ProcessEnv) => {
        env.DIRECTORY_DB_ROLE = "support";
        env.DIRECTORY_DATABASE_URL =
          "postgresql://support:directory-secret@db/go_electric";
      },
    ],
    [
      "directory URL overrides identity",
      (env: NodeJS.ProcessEnv) => {
        env.DIRECTORY_DATABASE_URL =
          "postgresql://directory:directory-secret@db/go_electric?user=tenant";
      },
    ],
    [
      "duplicate directory password",
      (env: NodeJS.ProcessEnv) => {
        env.DIRECTORY_DATABASE_URL =
          "postgresql://directory:support-secret@db/go_electric";
      },
    ],
    [
      "missing support URL",
      (env: NodeJS.ProcessEnv) => delete env.SUPPORT_DATABASE_URL,
    ],
    [
      "missing support role",
      (env: NodeJS.ProcessEnv) => delete env.SUPPORT_DB_ROLE,
    ],
    [
      "mismatched support role",
      (env: NodeJS.ProcessEnv) => {
        env.SUPPORT_DB_ROLE = "other_support";
      },
    ],
    [
      "duplicated role",
      (env: NodeJS.ProcessEnv) => {
        env.SUPPORT_DATABASE_URL =
          "postgresql://tenant:support-secret@db/go_electric";
      },
    ],
    [
      "duplicated credential",
      (env: NodeJS.ProcessEnv) => {
        env.SUPPORT_DATABASE_URL =
          "postgresql://support:tenant-secret@db/go_electric";
      },
    ],
    [
      "query-string credential override",
      (env: NodeJS.ProcessEnv) => {
        env.SUPPORT_DATABASE_URL =
          "postgresql://support:support-secret@db/go_electric?user=tenant";
      },
    ],
  ])("rejects %s", (_, mutate: (env: NodeJS.ProcessEnv) => void) => {
    const env = environment();
    mutate(env);
    expect(() => readRuntimeConfig(env)).toThrow();
  });
});
