// Legacy reference helper for regression tests only.
import { Logger } from "@nestjs/common";
import { Pool } from "pg";

export function createPool(connectionString: string): Pool {
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 2000,
    statement_timeout: 2000,
    query_timeout: 2500,
  });
  pool.on("error", () => {
    Logger.warn("An idle database connection was lost.", "DatabasePool");
  });
  return pool;
}
