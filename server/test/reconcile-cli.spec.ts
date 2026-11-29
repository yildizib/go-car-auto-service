import { reconcile, readWorkerConfig } from "../src/adapters/media/reconcile";

describe("media reconciliation CLI configuration", () => {
  const url =
    "postgresql://go_electric_media_worker:secret@localhost:5432/go_electric";

  it("accepts only the dedicated worker URL and role", () => {
    expect(
      readWorkerConfig({
        MEDIA_WORKER_DATABASE_URL: url,
        MEDIA_WORKER_DB_ROLE: "go_electric_media_worker",
      }),
    ).toEqual({ url, role: "go_electric_media_worker" });
  });

  it("rejects missing, malformed, and mismatched worker configuration", () => {
    for (const env of [
      {},
      { MEDIA_WORKER_DATABASE_URL: "not-a-url" },
      {
        MEDIA_WORKER_DATABASE_URL:
          "postgresql://go_electric_media_worker@localhost:5432/go_electric",
        MEDIA_WORKER_DB_ROLE: "go_electric_media_worker",
      },
      {
        MEDIA_WORKER_DATABASE_URL: url,
        MEDIA_WORKER_DB_ROLE: "go_electric_tenant",
      },
      {
        MEDIA_WORKER_DATABASE_URL: url,
        MEDIA_WORKER_DB_ROLE: "Invalid-role",
      },
      {
        MEDIA_WORKER_DATABASE_URL: `${url}?options=-c%20role%3Downer`,
        MEDIA_WORKER_DB_ROLE: "go_electric_media_worker",
      },
    ])
      expect(() => readWorkerConfig(env)).toThrow(
        /Media worker database connection|Invalid media worker database connection/,
      );
  });

  it("destroys its CLI-only worker source after success and failure", async () => {
    const destroy = jest.fn().mockResolvedValue(undefined);
    const source = {
      role: "worker" as const,
      dataSource: { isInitialized: true, destroy },
    };
    const dependencies = {
      createSource: jest.fn().mockResolvedValue(source),
      storageFromEnvironment: jest.fn().mockResolvedValue({}),
      run: jest.fn().mockResolvedValue({ removed: 2, failed: 0 }),
    };
    await expect(
      reconcile(
        {
          MEDIA_WORKER_DATABASE_URL: url,
          MEDIA_WORKER_DB_ROLE: "go_electric_media_worker",
        },
        dependencies,
      ),
    ).resolves.toEqual({ removed: 2, failed: 0 });
    expect(dependencies.createSource).toHaveBeenCalledWith(
      url,
      "go_electric_media_worker",
    );
    expect(destroy).toHaveBeenCalledTimes(1);

    destroy.mockClear();
    dependencies.run.mockRejectedValueOnce(new Error("reference unavailable"));
    await expect(
      reconcile(
        {
          MEDIA_WORKER_DATABASE_URL: url,
          MEDIA_WORKER_DB_ROLE: "go_electric_media_worker",
        },
        dependencies,
      ),
    ).rejects.toThrow("reference unavailable");
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
