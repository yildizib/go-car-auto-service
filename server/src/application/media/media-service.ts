import { createHash, randomBytes } from "node:crypto";
import {
  MediaAuthorizer,
  MediaCatalog,
  MediaContentValidator,
  MAX_MEDIA_BYTES,
  MediaRecord,
  MediaReconciliationCatalog,
  MediaStorage,
  MediaType,
} from "../../ports/media/media-storage";

function validId(id: string): boolean {
  return (
    typeof id === "string" &&
    /^[1-9][0-9]*$/.test(id) &&
    id.length <= 19 &&
    BigInt(id) <= 9223372036854775807n
  );
}

export interface MediaSummary {
  id: string;
  mimeType: MediaType;
  sizeBytes: number;
  sha256: string;
}

/** Internal application service; HTTP endpoints must supply trusted principals. */
export class MediaService {
  constructor(
    private readonly storage: MediaStorage,
    private readonly catalog: MediaCatalog,
    private readonly authorizer: MediaAuthorizer,
    private readonly contentValidator: MediaContentValidator,
  ) {}

  async upload(
    principal: unknown,
    tenantId: string,
    mimeType: string,
    bytes: Buffer,
  ): Promise<MediaSummary> {
    if (!(await this.authorizer.canUpload(principal, tenantId)))
      throw new Error("Media access denied");
    if (
      !Buffer.isBuffer(bytes) ||
      bytes.length === 0 ||
      bytes.length > MAX_MEDIA_BYTES
    )
      throw new Error("Invalid media size");
    const content = Buffer.from(bytes);
    const type = await this.contentValidator.validate(mimeType, content);
    const key = randomBytes(32).toString("hex");
    const metadata: Omit<MediaRecord, "id"> = {
      tenantId,
      storageKey: key,
      mimeType: type,
      sizeBytes: content.length,
      sha256: createHash("sha256").update(content).digest("hex"),
    };
    let written = false;
    let result: Awaited<ReturnType<MediaCatalog["createWithFile"]>>;
    try {
      result = await this.catalog.createWithFile(metadata, async () => {
        await this.storage.put(key, content);
        written = true;
      });
    } catch {
      throw new Error("Media metadata outcome unknown");
    }
    // Only a confirmed rollback permits immediate compensation. A lost commit
    // response may mean the object is referenced and must be retained.
    if (result.outcome === "rolledBack") {
      if (written) await this.storage.remove(key);
      throw new Error("Media metadata was not committed");
    }
    if (result.outcome === "unknown")
      throw new Error("Media metadata outcome unknown");
    if (!written || !validId(result.id))
      throw new Error("Media catalog contract violation");
    return {
      id: result.id,
      mimeType: type,
      sizeBytes: content.length,
      sha256: metadata.sha256,
    };
  }

  async download(
    principal: unknown,
    tenantId: string,
    id: string,
  ): Promise<{ metadata: MediaSummary; bytes: Buffer }> {
    if (!validId(id)) throw new Error("Media not found");
    let record: MediaRecord | null;
    try {
      record = await this.catalog.findById(tenantId, id);
    } catch {
      throw new Error("Media metadata unavailable");
    }
    if (!record || record.tenantId !== tenantId || record.id !== id)
      throw new Error("Media not found");
    if (!(await this.authorizer.canDownload(principal, record)))
      throw new Error("Media access denied");
    const bytes = await this.storage.read(record.storageKey);
    if (
      bytes.length !== record.sizeBytes ||
      createHash("sha256").update(bytes).digest("hex") !== record.sha256
    )
      throw new Error("Media integrity check failed");
    await this.contentValidator.validate(record.mimeType, bytes);
    return {
      metadata: {
        id: record.id,
        mimeType: record.mimeType,
        sizeBytes: record.sizeBytes,
        sha256: record.sha256,
      },
      bytes,
    };
  }
}

/** Run as an authorized operator against authoritative cross-tenant metadata. */
export class MediaReconciler {
  constructor(
    private readonly storage: MediaStorage,
    private readonly catalog: MediaReconciliationCatalog,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async removeOrphans(): Promise<{ removed: number; failed: number }> {
    const now = this.clock();
    if (!Number.isFinite(now.getTime()))
      throw new Error("Invalid reconciliation time");
    const cutoff = now.getTime() - 24 * 60 * 60 * 1000;
    let removed = 0;
    let failed = 0;
    for (const candidate of await this.storage.list()) {
      if (candidate.modifiedAt.getTime() > cutoff) continue;
      try {
        await this.catalog.withKeyLock(candidate.key, async (isReferenced) => {
          const current = await this.storage.modifiedAt(candidate.key);
          if (
            current &&
            current.getTime() <= cutoff &&
            !(await isReferenced())
          ) {
            await this.storage.remove(candidate.key);
            removed++;
          }
        });
      } catch {
        failed++;
      }
    }
    return { removed, failed };
  }
}
