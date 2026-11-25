import { Logger } from "@nestjs/common";
import { Pool } from "pg";

export function createPool(connectionString: string): Pool {
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
  pool.on("error", () => {
    Logger.warn("An idle database connection was lost.", "DatabasePool");
  });
  return pool;
}
