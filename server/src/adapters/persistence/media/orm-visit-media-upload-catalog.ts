import {
  OperationMediaUploadTarget,
  VisitMediaSummary,
  VisitMediaUploadCatalog,
} from "../../../application/media/visit-media-upload";
import {
  MAX_MEDIA_BYTES,
  MediaRecord,
} from "../../../ports/media/media-storage";
import { TenantContext } from "../../../ports/tenant-context";
import { ScopedDataSource } from "../orm/runtime-sources";
import { ServiceVisitEntity } from "../orm/service-visit.entity";
import { assertStaffSession, getVerifiedRepository } from "../orm/tenant-scope";
import {
  MediaAssetEntity,
  ServiceOperationEntity,
  VisitMediaEntity,
} from "../orm/work-media.entity";
import {
  lockTenantAdministration,
  permissionAllowed,
  permissionWriteContext,
} from "../permissions/orm-permission-security";
import { keyPattern } from "./media-lock";
import { activeMediaOperation } from "./operation-media.repository";
import {
  lockMediaKey,
  mediaLocationStillAssigned,
  withMediaTenantTransaction,
} from "./orm-media-scope";

type Decision =
  | { outcome: "created" | "replayed"; media: VisitMediaSummary }
  | { outcome: "conflict" | "forbidden" | "not_found" };

/**
 * The context is derived from an authenticated selection, never request JSON.
 * HTTP callers must additionally supply their verified staff-session hash so
 * revocation is checked within this transaction.
 */
export class OrmVisitMediaUploadCatalog implements VisitMediaUploadCatalog {
  constructor(
    private readonly source: ScopedDataSource<"tenant">,
    private readonly context: TenantContext,
    private readonly staffSessionHash: string,
    private readonly target?: OperationMediaUploadTarget,
  ) {}

  async createOrReplay(
    visitId: string,
    uploadKey: string,
    record: Omit<MediaRecord, "id">,
    writeFile: () => Promise<void>,
  ): ReturnType<VisitMediaUploadCatalog["createOrReplay"]> {
    if (
      !this.context.write ||
      !/^[a-f0-9]{64}$/.test(this.staffSessionHash) ||
      record.tenantId !== this.context.tenantId ||
      !/^[1-9][0-9]{0,18}$/.test(visitId) ||
      BigInt(visitId) > 9223372036854775807n ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
        uploadKey,
      ) ||
      !keyPattern.test(record.storageKey) ||
      !["image/png", "image/jpeg"].includes(record.mimeType) ||
      !Number.isSafeInteger(record.sizeBytes) ||
      record.sizeBytes < 1 ||
      record.sizeBytes > MAX_MEDIA_BYTES ||
      !/^[0-9a-f]{64}$/.test(record.sha256)
    )
      return { outcome: "rolledBack" };

    const context = {
      ...this.context,
      write: { ...this.context.write, action: "media.add" },
    };
    const target = this.target;
    const purpose =
      target?.kind === "new_free"
        ? "operation_initial"
        : (target?.kind ?? "intake");
    const result = await withMediaTenantTransaction<Decision>(
      this.source,
      context,
      async (manager) => {
        await assertStaffSession(manager, this.staffSessionHash);
        // All permission and assignment writers use this same tenant lock.
        await lockTenantAdministration(manager, context.tenantId);
        await assertStaffSession(manager, this.staffSessionHash);
        if (
          !(await mediaLocationStillAssigned(manager)) ||
          !(await permissionAllowed(manager, "visit.read")) ||
          !(await permissionAllowed(
            manager,
            "media.add",
            context.write.locationId,
          )) ||
          (target?.kind === "new_free" &&
            !(await permissionAllowed(
              manager,
              "operation.create",
              context.write.locationId,
            )))
        )
          return { outcome: "forbidden" };

        // A visit row lock serializes same-key attempts and visit closure.
        const visit = await getVerifiedRepository(
          manager,
          ServiceVisitEntity,
        ).findOne({
          where: { tenantId: context.tenantId, id: visitId },
          lock: { mode: "pessimistic_write" },
        });
        if (!visit || visit.locationId !== context.write.locationId)
          return { outcome: "not_found" };
        // A session can expire while the visit row lock is blocked.
        await assertStaffSession(manager, this.staffSessionHash);
        if (visit.status !== "open") return { outcome: "conflict" };
        if (
          target?.kind === "operation" &&
          !(await activeMediaOperation(
            manager,
            context.tenantId,
            visitId,
            target.operationId,
          ))
        )
          return { outcome: "not_found" };

        const links = getVerifiedRepository(manager, VisitMediaEntity);
        const existing = await links.findOneBy({
          tenantId: context.tenantId,
          visitId,
          uploadKey,
        });
        if (existing) {
          const asset = await getVerifiedRepository(
            manager,
            MediaAssetEntity,
          ).findOneBy({
            tenantId: context.tenantId,
            id: existing.assetId,
          });
          if (
            existing.deletedAt !== null ||
            existing.purpose !== purpose ||
            (target?.kind !== "new_free" &&
              existing.operationId !== (target?.operationId ?? null)) ||
            !asset ||
            asset.status !== "active" ||
            asset.mimeType !== record.mimeType ||
            asset.sizeBytes !== String(record.sizeBytes) ||
            asset.sha256 !== record.sha256
          )
            return { outcome: "conflict" };
          if (target?.kind === "new_free") {
            const operation =
              existing.operationId &&
              (await activeMediaOperation(
                manager,
                context.tenantId,
                visitId,
                existing.operationId,
              ));
            if (
              !operation ||
              operation.kind !== "free" ||
              operation.title !== target.title
            )
              return { outcome: "conflict" };
          }
          const timestamp = await getVerifiedRepository(
            manager,
            VisitMediaEntity,
          )
            .createQueryBuilder("link")
            .select(
              `to_char(link.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
              "createdAt",
            )
            .where("link.tenant_id = :tenant AND link.id = :id", {
              tenant: context.tenantId,
              id: existing.id,
            })
            .getRawOne<{ createdAt: string }>();
          if (!timestamp) throw new Error("Media link unavailable");
          return {
            outcome: "replayed",
            media: {
              id: existing.id,
              version: existing.version,
              visitId,
              assetId: asset.id,
              mimeType: record.mimeType,
              sizeBytes: record.sizeBytes,
              sha256: record.sha256,
              createdAt: timestamp.createdAt,
              ...(existing.operationId === null
                ? {}
                : { operationId: existing.operationId }),
            },
          };
        }

        await lockMediaKey(manager, record.storageKey);
        await writeFile();
        const { actor, eventTime: time } =
          await permissionWriteContext(manager);
        let operationId =
          target?.kind === "operation" ? target.operationId : null;
        if (target?.kind === "new_free") {
          const operations = getVerifiedRepository(
            manager,
            ServiceOperationEntity,
          );
          const operation = await operations.save(
            operations.create({
              tenantId: context.tenantId,
              visitId,
              kind: "free",
              templateRevisionId: null,
              title: target.title,
              note: null,
              createdAt: time,
              createdBy: actor,
            }),
          );
          operationId = operation.id;
        }
        const insertedAsset = await getVerifiedRepository(
          manager,
          MediaAssetEntity,
        )
          .createQueryBuilder()
          .insert()
          .values({
            tenantId: context.tenantId,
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
        const assetId = insertedAsset.raw[0]?.id as string | undefined;
        if (!assetId) throw new Error("Media metadata unavailable");
        const insertedLink = await getVerifiedRepository(
          manager,
          VisitMediaEntity,
        )
          .createQueryBuilder()
          .insert()
          .values({
            tenantId: context.tenantId,
            visitId,
            operationId,
            assetId,
            purpose,
            uploadKey,
            createdAt: time,
            createdBy: actor,
          })
          .returning(["id"])
          .execute();
        const id = insertedLink.raw[0]?.id as string | undefined;
        if (!id) throw new Error("Media link unavailable");
        return {
          outcome: "created",
          media: {
            id,
            version: "1",
            visitId,
            assetId,
            mimeType: record.mimeType,
            sizeBytes: record.sizeBytes,
            sha256: record.sha256,
            createdAt: time.toISOString().replace("Z", "000Z"),
            ...(operationId === null ? {} : { operationId }),
          },
        };
      },
    );
    return result.outcome === "committed" ? result.value : result;
  }
}
