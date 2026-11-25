/** Internal object keys never leave the server. Implementations must use exclusive writes. */
export interface MediaStorage {
  put(key: string, bytes: Buffer): Promise<void>;
  read(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  modifiedAt(key: string): Promise<Date | null>;
  list(): Promise<ReadonlyArray<{ key: string; modifiedAt: Date }>>;
}

export type MediaType = "image/png" | "image/jpeg";
export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
export interface MediaContentValidator {
  validate(type: string, bytes: Buffer): Promise<MediaType>;
}
export interface MediaRecord {
  id: string;
  tenantId: string;
  storageKey: string;
  mimeType: MediaType;
  sizeBytes: number;
  sha256: string;
}

/**
 * This boundary requires a lock shared by every uploader and reconciler, held
 * until the metadata transaction has definitely committed or rolled back.
 * `createWithFile` must call writeFile under a transaction-scoped key lock,
 * insert metadata, commit, then report the commit outcome. `isReferenced`
 * uses that same locked transaction and checks across all tenants.
 * Return rolledBack only when rollback is confirmed; unknown must be retained.
 */
export interface MediaReconciliationCatalog {
  withKeyLock<T>(
    key: string,
    work: (isReferenced: () => Promise<boolean>) => Promise<T>,
  ): Promise<T>;
}

export interface MediaCatalog {
  createWithFile(
    record: Omit<MediaRecord, "id">,
    writeFile: () => Promise<void>,
  ): Promise<
    | { outcome: "committed"; id: string }
    | { outcome: "rolledBack" }
    | { outcome: "unknown" }
  >;
  findById(tenantId: string, id: string): Promise<MediaRecord | null>;
}

/** Resolvers derive identity and permission from trusted server authentication. */
export interface MediaAuthorizer {
  canUpload(principal: unknown, tenantId: string): Promise<boolean>;
  canDownload(principal: unknown, record: MediaRecord): Promise<boolean>;
}
