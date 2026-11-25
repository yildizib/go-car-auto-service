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
