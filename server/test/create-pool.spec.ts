import { Logger } from "@nestjs/common";
import { createPool } from "../src/adapters/persistence/create-pool";

it("handles idle connection errors without exposing error details", async () => {
  const log = jest.spyOn(Logger, "warn").mockImplementation(() => undefined);
  const pool = createPool("postgresql://localhost/example");
  expect(pool.options).toMatchObject({
    connectionTimeoutMillis: 2000,
    statement_timeout: 2000,
    query_timeout: 2500,
  });
  pool.emit("error", new Error("secret connection detail"));
  expect(log).toHaveBeenCalledWith(
    "An idle database connection was lost.",
    "DatabasePool",
  );
  await pool.end();
  log.mockRestore();
});
