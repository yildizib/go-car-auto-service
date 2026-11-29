import {
  MAX_MEDIA_BYTES,
  MediaCatalog,
  MediaRecord,
  MediaType,
} from "../../../ports/media/media-storage";
import { ScopedDataSource } from "../orm/runtime-sources";
import { getVerifiedRepository } from "../orm/tenant-scope";
import { MediaAssetEntity } from "../orm/work-media.entity";
import { TenantContext } from "../../../ports/tenant-context";
import { keyPattern } from "./media-lock";
import {
  lockMediaKey,
  mediaWriteAuthorization,
  withMediaTenantTransaction,
} from "./orm-media-scope";

export class OrmMediaCatalog implements MediaCatalog {
  constructor(
    private readonly source: ScopedDataSource<"tenant">,
    private readonly context: TenantContext,
  ) {}
  async createWithFile(
    record: Omit<MediaRecord, "id">,
    writeFile: () => Promise<void>,
  ): Promise<
    | { outcome: "committed"; id: string }
    | { outcome: "rolledBack" }
    | { outcome: "unknown" }
  > {
    if (
      record.tenantId !== this.context.tenantId ||
      !this.context.write ||
      !keyPattern.test(record.storageKey)
    )
      return { outcome: "rolledBack" };
    const result = await withMediaTenantTransaction(
      this.source,
      {
        ...this.context,
        write: { ...this.context.write, action: "media.add" },
      },
      async (manager) => {
        const { actor, time } = await mediaWriteAuthorization(
          manager,
          record.tenantId,
          this.context.write!.locationId,
        );
        await lockMediaKey(manager, record.storageKey);
        await writeFile();
        const inserted = await getVerifiedRepository(manager, MediaAssetEntity)
          .createQueryBuilder()
          .insert()
          .values({
            tenantId: record.tenantId,
            storageKey: record.storageKey,
            mimeType: record.mimeType,
            sizeBytes: String(record.sizeBytes),
            sha256: record.sha256,
            status: "active",
            createdAt: time,
            createdBy: actor,
          })
          .returning(["id"])
          .execute();
        const id = inserted.raw[0]?.id as string | undefined;
        if (!id) throw new Error("Media metadata unavailable");
        return id;
      },
    );
    return result.outcome === "committed"
      ? { outcome: "committed", id: result.value }
      : result;
  }
  async findById(tenantId: string, id: string): Promise<MediaRecord | null> {
    if (tenantId !== this.context.tenantId) return null;
    const result = await withMediaTenantTransaction(
      this.source,
      {
        tenantId: this.context.tenantId,
        actorId: this.context.actorId,
        requestId: this.context.requestId,
      },
      async (manager) => {
        const row = await getVerifiedRepository(
          manager,
          MediaAssetEntity,
        ).findOneBy({
          tenantId,
          id,
          status: "active",
        });
        if (!row) return null;
        const size = Number(row.sizeBytes);
        if (
          !keyPattern.test(row.storageKey) ||
          !["image/png", "image/jpeg"].includes(row.mimeType) ||
          !Number.isSafeInteger(size) ||
          size < 1 ||
          size > MAX_MEDIA_BYTES ||
          !/^[a-f0-9]{64}$/.test(row.sha256)
        )
          throw new Error("Invalid media metadata");
        return {
          id: row.id,
          tenantId: row.tenantId,
          storageKey: row.storageKey,
          mimeType: row.mimeType as MediaType,
          sizeBytes: size,
          sha256: row.sha256,
        };
      },
    );
    if (result.outcome !== "committed")
      throw new Error("Media catalog unavailable");
    return result.value;
  }
}
