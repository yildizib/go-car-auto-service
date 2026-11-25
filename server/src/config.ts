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
