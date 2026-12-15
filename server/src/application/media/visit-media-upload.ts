import { createHash, randomBytes } from "node:crypto";
import {
  MAX_MEDIA_BYTES,
  MediaContentValidator,
  MediaRecord,
  MediaStorage,
  MediaType,
} from "../../ports/media/media-storage";

export interface VisitMediaSummary {
  id: string;
  version: string;
  visitId: string;
  assetId: string;
  mimeType: MediaType;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
  operationId?: string;
}

export type OperationMediaUploadTarget =
  | { kind: "operation"; operationId: string }
  | { kind: "new_free"; title: string };

export type VisitMediaSelection = {
  token: string;
  tenant: string;
  location: string;
  request: string;
};
export type DeletedMediaLink = {
  id: string;
  version: string;
  visitId: string;
  locationId: string;
  operationId: string;
  assetId: string;
  deletedAt: string;
  deletedBy: string;
};

export class VisitMediaAccessError extends Error {
  constructor(
    readonly kind: "forbidden" | "not_found" | "conflict" | "unavailable",
  ) {
    super(kind);
  }
}

export abstract class VisitMediaAccess {
  abstract authorizeUpload(
    selection: VisitMediaSelection,
    visitId: string,
    target?: OperationMediaUploadTarget,
  ): Promise<void>;
  abstract upload(
    selection: VisitMediaSelection,
    visitId: string,
    key: string,
    mime: string,
    bytes: Buffer,
    target?: OperationMediaUploadTarget,
  ): Promise<{ media: VisitMediaSummary; replayed: boolean }>;
  abstract list(
    selection: VisitMediaSelection,
    visitId: string,
    operationId?: string,
  ): Promise<{ items: VisitMediaSummary[] }>;
  abstract content(
    selection: VisitMediaSelection,
    visitId: string,
    linkId: string,
    operationId?: string,
  ): Promise<{ bytes: Buffer; mimeType: MediaType }>;
  abstract link(
    selection: VisitMediaSelection,
    visitId: string,
    operationId: string,
    sourceLinkId: string,
  ): Promise<{ id: string; version: string }>;
  abstract voidLink(
    selection: VisitMediaSelection,
    visitId: string,
    operationId: string,
    linkId: string,
    version: string,
  ): Promise<{ id: string; version: string }>;
  abstract listDeletedLinks(
    selection: VisitMediaSelection,
    limit: number,
    offset: number,
  ): Promise<{ items: DeletedMediaLink[] }>;
  abstract deletedLink(
    selection: VisitMediaSelection,
    id: string,
  ): Promise<DeletedMediaLink>;
  abstract restoreLink(
    selection: VisitMediaSelection,
    id: string,
    version: string,
  ): Promise<{ id: string; version: string }>;
}

/**
 * Implementations must reauthorize and lock the visit and permissions in the
 * transaction, serialize a visit/upload-key pair, and atomically insert both
 * the asset and intake link. A replay must compare MIME, size and digest,
 * including soft-deleted links, before deciding between replay and conflict.
 * The storage-key lock must be held while writing and until transaction end.
 */
export interface VisitMediaUploadCatalog {
  createOrReplay(
    visitId: string,
    uploadKey: string,
    record: Omit<MediaRecord, "id">,
    writeFile: () => Promise<void>,
  ): Promise<
    | { outcome: "created"; media: VisitMediaSummary }
    | { outcome: "replayed"; media: VisitMediaSummary }
    | { outcome: "conflict" }
    | { outcome: "forbidden" }
    | { outcome: "not_found" }
    | { outcome: "rolledBack" }
    | { outcome: "unknown" }
  >;
}

export class VisitMediaUploadError extends Error {
  constructor(
    readonly code:
      | "invalid_key"
      | "invalid_size"
      | "conflict"
      | "forbidden"
      | "not_found"
      | "unavailable",
  ) {
    super(code);
  }
}

/** Uploads one attachment only; visit creation is never retried here. */
export class VisitMediaUpload {
  constructor(
    private readonly storage: MediaStorage,
    private readonly catalog: VisitMediaUploadCatalog,
    private readonly validator: MediaContentValidator,
  ) {}

  async upload(
    tenantId: string,
    visitId: string,
    uploadKey: string,
    mimeType: string,
    bytes: Buffer,
  ): Promise<{ media: VisitMediaSummary; replayed: boolean }> {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
        uploadKey,
      )
    )
      throw new VisitMediaUploadError("invalid_key");
    if (
      !Buffer.isBuffer(bytes) ||
      bytes.length === 0 ||
      bytes.length > MAX_MEDIA_BYTES
    )
      throw new VisitMediaUploadError("invalid_size");
    const content = Buffer.from(bytes);
    const type = await this.validator.validate(mimeType, content);
    const key = randomBytes(32).toString("hex");
    const record = {
      tenantId,
      storageKey: key,
      mimeType: type,
      sizeBytes: content.length,
      sha256: createHash("sha256").update(content).digest("hex"),
    };
    let written = false;
    let result: Awaited<ReturnType<VisitMediaUploadCatalog["createOrReplay"]>>;
    try {
      result = await this.catalog.createOrReplay(
        visitId,
        uploadKey,
        record,
        async () => {
          await this.storage.put(key, content);
          written = true;
        },
      );
    } catch {
      // A thrown catalog error cannot prove rollback.
      throw new VisitMediaUploadError("unavailable");
    }
    if (result.outcome === "rolledBack") {
      if (written) await this.storage.remove(key);
      throw new VisitMediaUploadError("unavailable");
    }
    if (result.outcome === "conflict") {
      if (written) throw new VisitMediaUploadError("unavailable");
      throw new VisitMediaUploadError("conflict");
    }
    if (result.outcome === "forbidden" || result.outcome === "not_found") {
      if (written) throw new VisitMediaUploadError("unavailable");
      throw new VisitMediaUploadError(result.outcome);
    }
    if (result.outcome === "unknown")
      throw new VisitMediaUploadError("unavailable");
    if (
      (result.outcome === "created" && !written) ||
      (result.outcome === "replayed" && written) ||
      ![
        result.media.id,
        result.media.version,
        result.media.visitId,
        result.media.assetId,
      ].every(
        (id) =>
          /^[1-9][0-9]*$/.test(id) &&
          id.length <= 19 &&
          BigInt(id) <= 9223372036854775807n,
      ) ||
      result.media.visitId !== visitId ||
      result.media.mimeType !== type ||
      result.media.sizeBytes !== content.length ||
      result.media.sha256 !== record.sha256 ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(result.media.createdAt)
    )
      throw new VisitMediaUploadError("unavailable");
    return {
      media: result.media,
      replayed: result.outcome === "replayed",
    };
  }
}
