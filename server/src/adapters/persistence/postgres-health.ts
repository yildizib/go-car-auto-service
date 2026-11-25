import { Pool } from "pg";
import { DatabaseHealth } from "../../ports/database-health";
export class PostgresHealth implements DatabaseHealth {
  constructor(private readonly pool: Pool) {}
  async isReady(): Promise<boolean> {
    try {
      await this.pool.query("SELECT 1");
      return true;
    } catch {
      return false;
    }
  }
}
