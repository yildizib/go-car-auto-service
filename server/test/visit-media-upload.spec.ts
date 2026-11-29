import { createHash } from "node:crypto";
import {
  VisitMediaUpload,
  VisitMediaUploadCatalog,
} from "../src/application/media/visit-media-upload";
import { MediaStorage } from "../src/ports/media/media-storage";
import { MAX_MEDIA_BYTES } from "../src/ports/media/media-storage";

describe("visit media upload boundary", () => {
  const uploadKey = "f9908b00-7b7c-4afe-a6c0-71d874eae393";
  const bytes = Buffer.from("image bytes");
  const media = {
    id: "123",
    version: "1",
    visitId: "2",
    assetId: "456",
    mimeType: "image/png" as const,
    sizeBytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    createdAt: "2026-11-29T12:00:00.000000Z",
  };
  let storage: jest.Mocked<MediaStorage>;
  let catalog: jest.Mocked<VisitMediaUploadCatalog>;
  let upload: VisitMediaUpload;

  beforeEach(() => {
    storage = {
      put: jest.fn().mockResolvedValue(undefined),
      read: jest.fn(),
      remove: jest.fn().mockResolvedValue(undefined),
      modifiedAt: jest.fn(),
      list: jest.fn(),
    };
    catalog = { createOrReplay: jest.fn() };
    upload = new VisitMediaUpload(storage, catalog, {
      validate: jest.fn().mockResolvedValue("image/png"),
    });
  });

  it("returns only link metadata after the file and transaction commit", async () => {
    catalog.createOrReplay.mockImplementation(
      async (_visit, _key, _record, write) => {
        await write();
        return { outcome: "created", media };
      },
    );
    const result = await upload.upload("1", "2", uploadKey, "image/png", bytes);
    expect(result).toEqual({
      media,
      replayed: false,
    });
    expect(storage.put).toHaveBeenCalledTimes(1);
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it("replays without creating a second file and reports mismatches", async () => {
    catalog.createOrReplay.mockResolvedValueOnce({
      outcome: "replayed",
      media,
    });
    expect(
      (await upload.upload("1", "2", uploadKey, "image/png", bytes)).replayed,
    ).toBe(true);
    catalog.createOrReplay.mockResolvedValueOnce({ outcome: "conflict" });
    await expect(
      upload.upload("1", "2", uploadKey, "image/png", bytes),
    ).rejects.toMatchObject({
      code: "conflict",
    });
    expect(storage.put).not.toHaveBeenCalled();
  });

  it.each(["rolledBack", "unknown", "throw"] as const)(
    "only deletes a written file for confirmed %s",
    async (outcome) => {
      catalog.createOrReplay.mockImplementation(
        async (_visit, _key, _record, write) => {
          await write();
          if (outcome === "throw") throw new Error("connection lost");
          return { outcome };
        },
      );
      await expect(
        upload.upload("1", "2", uploadKey, "image/png", bytes),
      ).rejects.toMatchObject({
        code: "unavailable",
      });
      expect(storage.remove).toHaveBeenCalledTimes(
        outcome === "rolledBack" ? 1 : 0,
      );
    },
  );

  it("rejects noncanonical keys and empty content before catalog access", async () => {
    await expect(
      upload.upload("1", "2", uploadKey.toUpperCase(), "image/png", bytes),
    ).rejects.toMatchObject({
      code: "invalid_key",
    });
    await expect(
      upload.upload("1", "2", uploadKey, "image/png", Buffer.alloc(0)),
    ).rejects.toMatchObject({
      code: "invalid_size",
    });
    expect(catalog.createOrReplay).not.toHaveBeenCalled();
  });

  it("rejects oversized content before validation or persistence", async () => {
    await expect(
      upload.upload(
        "1",
        "2",
        uploadKey,
        "image/png",
        Buffer.alloc(MAX_MEDIA_BYTES + 1),
      ),
    ).rejects.toMatchObject({ code: "invalid_size" });
    expect(catalog.createOrReplay).not.toHaveBeenCalled();
  });

  it("does not delete a potentially committed file if the catalog violates its contract", async () => {
    catalog.createOrReplay.mockImplementation(
      async (_visit, _key, _record, write) => {
        await write();
        return { outcome: "replayed", media };
      },
    );
    await expect(
      upload.upload("1", "2", uploadKey, "image/png", bytes),
    ).rejects.toMatchObject({ code: "unavailable" });
    expect(storage.remove).not.toHaveBeenCalled();
  });
});
