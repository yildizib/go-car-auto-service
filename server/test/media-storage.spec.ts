import { readFileSync } from "node:fs";
import {
  chmod,
  mkdtemp,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { PrivateFilesystem } from "../src/adapters/persistence/media/private-filesystem";
import {
  MediaReconciler,
  MediaService,
} from "../src/application/media/media-service";
import { SharpMediaValidator } from "../src/adapters/media/sharp-media-validator";
import { MAX_MEDIA_BYTES } from "../src/ports/media/media-storage";
import {
  MediaAuthorizer,
  MediaCatalog,
  MediaRecord,
  MediaReconciliationCatalog,
} from "../src/ports/media/media-storage";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
);
const validator = new SharpMediaValidator();
const authorization: MediaAuthorizer = {
  canUpload: async (principal) => principal === "allowed",
  canDownload: async (principal) => principal === "allowed",
};

class TestCatalog implements MediaCatalog, MediaReconciliationCatalog {
  readonly rows = new Map<string, MediaRecord>();
  readonly locks = new Map<string, Promise<void>>();
  mode:
    | "commit"
    | "rollback"
    | "unknown"
    | "unknownCommitted"
    | "throwAfterWrite" = "commit";
  failLookup = false;
  pause?: () => Promise<void>;

  async withKeyLock<T>(
    key: string,
    work: (referenced: () => Promise<boolean>) => Promise<T>,
  ): Promise<T> {
    const previous = this.locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.locks.set(key, next);
    await previous;
    try {
      return await work(async () => {
        if (this.failLookup) throw new Error("database unavailable");
        return [...this.rows.values()].some(
          (record) => record.storageKey === key,
        );
      });
    } finally {
      release();
      if (this.locks.get(key) === next) this.locks.delete(key);
    }
  }

  async createWithFile(
    record: Omit<MediaRecord, "id">,
    writeFile: () => Promise<void>,
  ) {
    return this.withKeyLock(record.storageKey, async () => {
      await writeFile();
      if (this.pause) await this.pause();
      if (this.mode === "throwAfterWrite")
        throw new Error("sensitive internal detail");
      if (this.mode === "rollback") return { outcome: "rolledBack" as const };
      if (this.mode === "unknown") return { outcome: "unknown" as const };
      if (this.mode === "unknownCommitted") {
        this.rows.set("1", { ...record, id: "1" });
        return { outcome: "unknown" as const };
      }
      const id = String(this.rows.size + 1);
      this.rows.set(id, { ...record, id });
      return { outcome: "committed" as const, id };
    });
  }

  async findById(tenantId: string, id: string): Promise<MediaRecord | null> {
    const record = this.rows.get(id);
    return record?.tenantId === tenantId ? record : null;
  }
}

describe("private media storage and application boundary", () => {
  let root: string;
  let first: PrivateFilesystem;
  let second: PrivateFilesystem;
  let catalog: TestCatalog;
  beforeEach(async () => {
    root = await mkdtemp(join(process.cwd(), ".media-test-"));
    first = await PrivateFilesystem.fromEnvironment({ MEDIA_ROOT: root });
    second = await PrivateFilesystem.fromEnvironment({ MEDIA_ROOT: root });
    catalog = new TestCatalog();
  });
  afterEach(async () => rm(root, { recursive: true, force: true }));

  it("validates size, type, image structure and CRC", async () => {
    await expect(validator.validate("image/png", png)).resolves.toBe(
      "image/png",
    );
    await expect(validator.validate("image/jpeg", png)).rejects.toThrow();
    await expect(
      validator.validate("image/svg+xml", Buffer.from("<svg/>")),
    ).rejects.toThrow();
    await expect(
      validator.validate("image/png", png.subarray(0, 20)),
    ).rejects.toThrow();
    await expect(
      validator.validate("image/jpeg", Buffer.from("ffd8ffd9", "hex")),
    ).rejects.toThrow();
    await expect(
      validator.validate("image/png", Buffer.alloc(MAX_MEDIA_BYTES + 1)),
    ).rejects.toThrow();
  });

  it("recognizes camera JPEG content and rejects malformed segments", async () => {
    const photo = readFileSync(join(__dirname, "media/valid-photo.jpg"));
    await expect(validator.validate("image/jpeg", photo)).resolves.toBe(
      "image/jpeg",
    );
    await expect(validator.validate("image/png", photo)).rejects.toThrow();
    await expect(
      validator.validate("image/jpeg", Buffer.alloc(0)),
    ).rejects.toThrow("size");
    await expect(
      validator.validate("image/jpeg", photo.subarray(0, photo.length - 1)),
    ).rejects.toThrow();
    const badLength = Buffer.from(photo);
    badLength.writeUInt16BE(0xffff, 4);
    await expect(validator.validate("image/jpeg", badLength)).rejects.toThrow();
    const badMarker = Buffer.from(photo);
    badMarker[2] = 0;
    await expect(validator.validate("image/jpeg", badMarker)).rejects.toThrow();
    const sof = photo.indexOf(Buffer.from([0xff, 0xc0]));
    expect(sof).toBeGreaterThan(0);
    const invalidDimensions = Buffer.from(photo);
    invalidDimensions.writeUInt16BE(0, sof + 5);
    await expect(
      validator.validate("image/jpeg", invalidDimensions),
    ).rejects.toThrow();
    const corruptPng = Buffer.from(png);
    corruptPng[20] ^= 1;
    await expect(validator.validate("image/png", corruptPng)).rejects.toThrow();
  });

  it("forces decoding and rejects a compressed image over the pixel limit", async () => {
    const oversized = await sharp({
      create: { width: 4001, height: 4000, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
    expect(oversized.length).toBeLessThan(MAX_MEDIA_BYTES);
    await expect(validator.validate("image/png", oversized)).rejects.toThrow(
      "invalid media",
    );
    const deceptiveJpeg = Buffer.from(
      "ffd8ffc0000b080001000101011100ffda0008010100003f0001ffd9",
      "hex",
    );
    await expect(
      validator.validate("image/jpeg", deceptiveJpeg),
    ).rejects.toThrow("invalid media");
  });

  it("shares an opaque private object between instances and denies unauthorized reads", async () => {
    const a = new MediaService(first, catalog, authorization, validator);
    const b = new MediaService(second, catalog, authorization, validator);
    await expect(a.upload("denied", "1", "image/png", png)).rejects.toThrow(
      "denied",
    );
    const metadata = await a.upload("allowed", "1", "image/png", png);
    expect(Object.keys(metadata).sort()).toEqual([
      "id",
      "mimeType",
      "sha256",
      "sizeBytes",
    ]);
    expect(metadata.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect((await b.download("allowed", "1", metadata.id)).bytes).toEqual(png);
    await expect(b.download("denied", "1", metadata.id)).rejects.toThrow(
      "denied",
    );
    await expect(b.download("allowed", "2", metadata.id)).rejects.toThrow(
      "not found",
    );
    await expect(b.download("allowed", "1", "999")).rejects.toThrow(
      "not found",
    );
    const record = catalog.rows.get(metadata.id)!;
    await second.remove(record.storageKey);
    await expect(b.download("allowed", "1", metadata.id)).rejects.toThrow(
      "unavailable",
    );
  });

  it("rejects corrupted files and refuses a world-accessible root", async () => {
    const service = new MediaService(first, catalog, authorization, validator);
    const metadata = await service.upload("allowed", "1", "image/png", png);
    const record = catalog.rows.get(metadata.id)!;
    const object = join(root, record.storageKey);
    expect((await stat(object)).mode & 0o777).toBe(0o600);
    await writeFile(object, Buffer.alloc(png.length));
    await expect(service.download("allowed", "1", metadata.id)).rejects.toThrow(
      "integrity",
    );
    await chmod(root, 0o707);
    await expect(
      PrivateFilesystem.fromEnvironment({ MEDIA_ROOT: root }),
    ).rejects.toThrow("unavailable");
  });

  it("cleans confirmed rollback but retains ambiguous outcomes for safe reconciliation", async () => {
    const service = new MediaService(first, catalog, authorization, validator);
    catalog.mode = "rollback";
    await expect(
      service.upload("allowed", "1", "image/png", png),
    ).rejects.toThrow("not committed");
    expect(await readdir(root)).toEqual([]);
    catalog.mode = "unknown";
    await expect(
      service.upload("allowed", "1", "image/png", png),
    ).rejects.toThrow("unknown");
    expect(await readdir(root)).toHaveLength(1);
    const reconciler = new MediaReconciler(second, catalog);
    expect(await reconciler.removeOrphans()).toEqual({ removed: 0, failed: 0 });
    catalog.failLookup = true;
    const future = new MediaReconciler(
      second,
      catalog,
      () => new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
    );
    expect(await future.removeOrphans()).toEqual({ removed: 0, failed: 1 });
    expect(await readdir(root)).toHaveLength(1);
    catalog.failLookup = false;
    expect(await future.removeOrphans()).toEqual({ removed: 1, failed: 0 });
  });

  it("retains a file and hides internal errors when metadata commit is uncertain", async () => {
    catalog.mode = "throwAfterWrite";
    const service = new MediaService(first, catalog, authorization, validator);
    await expect(
      service.upload("allowed", "1", "image/png", png),
    ).rejects.toThrow("metadata outcome unknown");
    expect(await readdir(root)).toHaveLength(1);
  });

  it("retains a committed object after an ambiguous database response", async () => {
    catalog.mode = "unknownCommitted";
    const service = new MediaService(first, catalog, authorization, validator);
    await expect(
      service.upload("allowed", "1", "image/png", png),
    ).rejects.toThrow("unknown");
    const reconcile = new MediaReconciler(
      second,
      catalog,
      () => new Date(Date.now() + 2 * 86400000),
    );
    expect(await reconcile.removeOrphans()).toEqual({ removed: 0, failed: 0 });
    expect((await service.download("allowed", "1", "1")).bytes).toEqual(png);
  });

  it("does not reconcile an upload while its shared key lock is held", async () => {
    let started!: () => void;
    let finish!: () => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    catalog.pause = async () => {
      started();
      await gate;
    };
    const upload = new MediaService(
      first,
      catalog,
      authorization,
      validator,
    ).upload("allowed", "1", "image/png", png);
    await ready;
    const cleanup = new MediaReconciler(
      second,
      catalog,
      () => new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
    ).removeOrphans();
    finish();
    await upload;
    expect(await cleanup).toEqual({ removed: 0, failed: 0 });
    expect(await readdir(root)).toHaveLength(1);
  });

  it("rejects invalid paths and symlinked objects without exposing paths", async () => {
    await expect(
      PrivateFilesystem.fromEnvironment({ MEDIA_ROOT: "relative" }),
    ).rejects.toThrow("unavailable");
    await expect(first.read("../secret")).rejects.toThrow("unavailable");
    const key = "a".repeat(64);
    const other = join(root, "other");
    await writeFile(other, "private");
    await symlink(other, join(root, key));
    await expect(first.read(key)).rejects.toThrow("unavailable");
    await expect(first.put(key, png)).rejects.toThrow("unavailable");
  });
});
