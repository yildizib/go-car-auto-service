export interface Config {
  port: number;
  databaseUrl: string;
}
export function readConfig(env: NodeJS.ProcessEnv): Config {
  const port = Number(env.PORT ?? "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("PORT must be an integer from 1 to 65535");
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  let url: URL;
  try {
    url = new URL(env.DATABASE_URL);
  } catch {
    throw new Error("DATABASE_URL must be a PostgreSQL URL");
  }
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    !url.pathname ||
    url.pathname === "/"
  )
    throw new Error(
      "DATABASE_URL must be a PostgreSQL URL with host and database",
    );
  return { port, databaseUrl: env.DATABASE_URL };
}

export interface PlatformConfig {
  databaseUrl: string;
  role: string;
  mfaKey: Buffer;
  rateKey: Buffer;
  trustedProxies: string;
}

export type RuntimeDatabaseConfig = {
  databaseUrl: string;
  role: string;
};

export interface RuntimeConfig {
  port: number;
  tenant: RuntimeDatabaseConfig;
  staff: RuntimeDatabaseConfig;
  platform: RuntimeDatabaseConfig;
  support: RuntimeDatabaseConfig;
  directory: RuntimeDatabaseConfig;
  supportLifecycle: RuntimeDatabaseConfig;
  platformMfaKey: Buffer;
  platformRateKey: Buffer;
  trustedProxies: string;
}
export function readPlatformConfig(
  env: NodeJS.ProcessEnv,
  tenantUrl: string,
  staffUrl: string,
): PlatformConfig {
  const url = env.PLATFORM_AUTH_DATABASE_URL;
  if (!url) throw new Error("PLATFORM_AUTH_DATABASE_URL is required");
  readConfig({ DATABASE_URL: url });
  const parsed = new URL(url);
  const role = decodeURIComponent(parsed.username);
  const password = decodeURIComponent(parsed.password);
  if (
    !password ||
    password === decodeURIComponent(new URL(tenantUrl).password) ||
    password === decodeURIComponent(new URL(staffUrl).password)
  )
    throw new Error("Platform auth requires distinct database credentials");
  if (
    !role ||
    role === decodeURIComponent(new URL(tenantUrl).username) ||
    role === decodeURIComponent(new URL(staffUrl).username)
  )
    throw new Error("Platform auth requires a distinct database role");
  function key(value: string | undefined): Buffer {
    if (!value || !/^[A-Za-z0-9+/]{43}=$/.test(value))
      throw new Error("Invalid platform auth key");
    const result = Buffer.from(value, "base64");
    if (result.length !== 32 || result.toString("base64") !== value)
      throw new Error("Invalid platform auth key");
    return result;
  }
  const mfaKey = key(env.PLATFORM_MFA_KEY),
    rateKey = key(env.PLATFORM_RATE_HMAC_KEY);
  if (mfaKey.equals(rateKey))
    throw new Error("Platform auth keys must be distinct");
  return {
    databaseUrl: url,
    role,
    mfaKey,
    rateKey,
    trustedProxies: env.PLATFORM_TRUSTED_PROXIES ?? "",
  };
}

function runtimeDatabase(
  env: NodeJS.ProcessEnv,
  name: string,
  expectedRoleName?: string,
): RuntimeDatabaseConfig {
  const databaseUrl = env[name];
  if (!databaseUrl) throw new Error(`${name} is required`);
  readConfig({ DATABASE_URL: databaseUrl });
  const parsed = new URL(databaseUrl);
  if (
    ["user", "username", "password"].some((name) =>
      parsed.searchParams.has(name),
    )
  )
    throw new Error(`${name} must not override URL credentials`);
  const role = decodeURIComponent(parsed.username);
  const password = decodeURIComponent(parsed.password);
  if (!role || !password)
    throw new Error(`${name} requires database credentials`);
  if (
    expectedRoleName &&
    (!/^[a-z][a-z0-9_]{0,62}$/.test(expectedRoleName) ||
      role !== expectedRoleName)
  )
    throw new Error(`${name} role does not match its configured role name`);
  return { databaseUrl, role };
}

// API runtime roles are configured independently from migration and worker
// credentials. The reconciliation CLI owns its worker source lifecycle.
export function readRuntimeConfig(env: NodeJS.ProcessEnv): RuntimeConfig {
  const base = readConfig(env);
  const tenant = runtimeDatabase(env, "DATABASE_URL");
  const staff = runtimeDatabase(env, "STAFF_AUTH_DATABASE_URL");
  const platform = runtimeDatabase(env, "PLATFORM_AUTH_DATABASE_URL");
  if (!env.SUPPORT_DB_ROLE) throw new Error("SUPPORT_DB_ROLE is required");
  const support = runtimeDatabase(
    env,
    "SUPPORT_DATABASE_URL",
    env.SUPPORT_DB_ROLE,
  );
  if (!env.DIRECTORY_DB_ROLE) throw new Error("DIRECTORY_DB_ROLE is required");
  const directory = runtimeDatabase(
    env,
    "DIRECTORY_DATABASE_URL",
    env.DIRECTORY_DB_ROLE,
  );
  if (!env.SUPPORT_LIFECYCLE_DB_ROLE)
    throw new Error("SUPPORT_LIFECYCLE_DB_ROLE is required");
  const supportLifecycle = runtimeDatabase(
    env,
    "SUPPORT_LIFECYCLE_DATABASE_URL",
    env.SUPPORT_LIFECYCLE_DB_ROLE,
  );
  const platformConfig = readPlatformConfig(
    env,
    tenant.databaseUrl,
    staff.databaseUrl,
  );
  if (
    platform.role !== platformConfig.role ||
    new Set([
      tenant.role,
      staff.role,
      platform.role,
      support.role,
      directory.role,
      supportLifecycle.role,
    ]).size !== 6
  )
    throw new Error("Runtime database roles must be distinct");
  const passwords = [
    tenant,
    staff,
    platform,
    support,
    directory,
    supportLifecycle,
  ].map(({ databaseUrl }) => decodeURIComponent(new URL(databaseUrl).password));
  if (new Set(passwords).size !== passwords.length)
    throw new Error("Runtime database credentials must be distinct");
  return {
    port: base.port,
    tenant,
    staff,
    platform,
    support,
    directory,
    supportLifecycle,
    platformMfaKey: platformConfig.mfaKey,
    platformRateKey: platformConfig.rateKey,
    trustedProxies: platformConfig.trustedProxies,
  };
}
