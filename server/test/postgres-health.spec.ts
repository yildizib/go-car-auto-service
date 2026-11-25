import { Pool } from "pg";
import { PostgresHealth } from "../src/adapters/persistence/postgres-health";

describe("PostgreSQL readiness adapter", () => {
  it("queries the database and reports ready", async () => {
    const query = jest.fn().mockResolvedValue({});
    const adapter = new PostgresHealth({ query } as unknown as Pool);
    await expect(adapter.isReady()).resolves.toBe(true);
    expect(query).toHaveBeenCalledWith("SELECT 1");
  });
  it("reports unavailable without leaking the database error", async () => {
    const query = jest
      .fn()
      .mockRejectedValue(new Error("sensitive database detail"));
    const adapter = new PostgresHealth({ query } as unknown as Pool);
    await expect(adapter.isReady()).resolves.toBe(false);
  });
});
