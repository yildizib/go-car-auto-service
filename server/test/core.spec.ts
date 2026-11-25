import { CheckReadiness } from "../src/application/check-readiness";
import { readConfig } from "../src/config";

describe("configuration", () => {
  it("rejects absent and invalid settings", () => {
    expect(() => readConfig({})).toThrow("DATABASE_URL");
    expect(() => readConfig({ DATABASE_URL: "no" })).toThrow("PostgreSQL");
    expect(() => readConfig({ DATABASE_URL: "http://db/x" })).toThrow(
      "PostgreSQL",
    );
    expect(() =>
      readConfig({ DATABASE_URL: "postgres://db/x", PORT: "0" }),
    ).toThrow("PORT");
  });
  it("accepts valid config and default port", () => {
    expect(readConfig({ DATABASE_URL: "postgres://db/x" })).toEqual({
      port: 3000,
      databaseUrl: "postgres://db/x",
    });
    expect(
      readConfig({ DATABASE_URL: "postgres://db/x", PORT: "3001" }).port,
    ).toBe(3001);
  });
});
describe("readiness use case", () => {
  it.each([true, false])("returns dependency readiness %s", async (ready) => {
    await expect(
      new CheckReadiness({ isReady: async () => ready }).execute(),
    ).resolves.toBe(ready);
  });
});
