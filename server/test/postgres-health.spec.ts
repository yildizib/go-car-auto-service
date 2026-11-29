import { PostgresHealth } from "../src/adapters/persistence/postgres-health";
import {
  isSourcePoisoned,
  poisonSource,
} from "../src/adapters/persistence/orm/source-health";

describe("PostgreSQL readiness adapter", () => {
  it("queries the database and reports ready", async () => {
    const query = jest.fn().mockResolvedValue({});
    const release = jest.fn().mockResolvedValue(undefined);
    const adapter = new PostgresHealth({
      role: "tenant",
      dataSource: {
        createQueryRunner: () => ({
          connect: jest.fn().mockResolvedValue(undefined),
          query,
          release,
        }),
      },
    } as never);
    await expect(adapter.isReady()).resolves.toBe(true);
    expect(query).toHaveBeenCalledWith("SELECT 1");
    expect(release).toHaveBeenCalled();
  });
  it("reports unavailable without leaking the database error", async () => {
    const query = jest
      .fn()
      .mockRejectedValue(new Error("sensitive database detail"));
    const adapter = new PostgresHealth({
      role: "tenant",
      dataSource: {
        createQueryRunner: () => ({
          connect: jest.fn().mockResolvedValue(undefined),
          query,
          release: jest.fn().mockResolvedValue(undefined),
        }),
      },
    } as never);
    await expect(adapter.isReady()).resolves.toBe(false);
  });
  it("fails closed when cleanup cannot be proven", async () => {
    const source = {
      role: "tenant" as const,
      dataSource: {
        createQueryRunner: () => ({
          connect: jest.fn().mockResolvedValue(undefined),
          query: jest.fn().mockResolvedValue({}),
          release: jest.fn().mockRejectedValue(new Error("release failed")),
        }),
      },
    };
    await expect(new PostgresHealth(source as never).isReady()).resolves.toBe(
      false,
    );
    expect(isSourcePoisoned(source.dataSource)).toBe(true);
  });
  it("observes poisoning that occurs while readiness is awaiting its query", async () => {
    let finish!: () => void;
    const waiting = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const source = {
      role: "tenant" as const,
      dataSource: {
        createQueryRunner: () => ({
          connect: jest.fn().mockResolvedValue(undefined),
          query: jest.fn(async () => {
            await waiting;
          }),
          release: jest.fn().mockResolvedValue(undefined),
        }),
      },
    };
    const pending = new PostgresHealth(source as never).isReady();
    poisonSource(source.dataSource);
    finish();
    await expect(pending).resolves.toBe(false);
  });
});
