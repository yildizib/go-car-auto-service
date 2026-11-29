import { createHash } from "node:crypto";
import { StaffContextService } from "../../../application/staff-context/service";
import {
  VisitMediaAccess,
  VisitMediaAccessError,
  VisitMediaSelection,
  VisitMediaSummary,
  VisitMediaUpload,
} from "../../../application/media/visit-media-upload";
import { tokenHash } from "../../../domain/staff-auth/password";
import {
  MediaStorage,
  MediaContentValidator,
  MAX_MEDIA_BYTES,
  MediaType,
} from "../../../ports/media/media-storage";
import { ScopedDataSource } from "../orm/runtime-sources";
import { ServiceVisitEntity } from "../orm/service-visit.entity";
import { assertStaffSession, getVerifiedRepository } from "../orm/tenant-scope";
import { MediaAssetEntity, VisitMediaEntity } from "../orm/work-media.entity";
import {
  lockTenantAdministration,
  permissionAllowed,
} from "../permissions/orm-permission-security";
import { withStaffContextRead } from "../staff-context/read";
import { withStaffContextWrite } from "../staff-context/write";
import { OrmVisitMediaUploadCatalog } from "./orm-visit-media-upload-catalog";
import { keyPattern } from "./media-lock";

type Stored = VisitMediaSummary & { storageKey: string };

export class ScopedVisitMedia implements VisitMediaAccess {
  constructor(
    private readonly context: StaffContextService,
    private readonly source: ScopedDataSource<"tenant">,
    private readonly storage: () => Promise<MediaStorage>,
    private readonly validator: MediaContentValidator,
  ) {}

  async authorizeUpload(
    s: VisitMediaSelection,
    visitId: string,
  ): Promise<void> {
    await withStaffContextWrite(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      "media.add",
      async (manager) => {
        await lockTenantAdministration(manager, s.tenant);
        await assertStaffSession(manager, tokenHash(s.token)!);
        if (
          !(await permissionAllowed(manager, "visit.read")) ||
          !(await permissionAllowed(manager, "media.add", s.location))
        )
          throw new VisitMediaAccessError("forbidden");
        const visit = await getVerifiedRepository(
          manager,
          ServiceVisitEntity,
        ).findOne({
          where: { id: visitId, tenantId: s.tenant },
          lock: { mode: "pessimistic_write" },
        });
        if (!visit || visit.locationId !== s.location)
          throw new VisitMediaAccessError("not_found");
        await assertStaffSession(manager, tokenHash(s.token)!);
        if (visit.status !== "open")
          throw new VisitMediaAccessError("conflict");
      },
    );
  }

  async upload(
    s: VisitMediaSelection,
    visitId: string,
    key: string,
    mime: string,
    bytes: Buffer,
  ) {
    const selection = await this.context.resolve(s.token, s.tenant, s.location);
    const hash = tokenHash(s.token);
    if (!hash) throw new VisitMediaAccessError("forbidden");
    const catalog = new OrmVisitMediaUploadCatalog(
      this.source,
      {
        tenantId: selection.tenantId,
        actorId: selection.actorId,
        requestId: s.request,
        write: { action: "media.add", locationId: selection.locationId },
      },
      hash,
    );
    let storage: MediaStorage;
    try {
      storage = await this.storage();
    } catch {
      throw new VisitMediaAccessError("unavailable");
    }
    return new VisitMediaUpload(storage, catalog, this.validator).upload(
      selection.tenantId,
      visitId,
      key,
      mime,
      bytes,
    );
  }

  private async records(
    s: VisitMediaSelection,
    visitId: string,
    linkId?: string,
  ): Promise<Stored[]> {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      async (manager) => {
        if (!(await permissionAllowed(manager, "visit.read")))
          throw new VisitMediaAccessError("forbidden");
        const visit = await getVerifiedRepository(
          manager,
          ServiceVisitEntity,
        ).findOneBy({ tenantId: s.tenant, id: visitId });
        if (!visit) throw new VisitMediaAccessError("not_found");
        const query = getVerifiedRepository(manager, VisitMediaEntity)
          .createQueryBuilder("link")
          .innerJoin(
            MediaAssetEntity,
            "asset",
            "asset.tenant_id = link.tenant_id AND asset.id = link.asset_id",
          )
          .select("link.id", "id")
          .addSelect("link.version", "version")
          .addSelect("link.visit_id", "visitId")
          .addSelect("asset.id", "assetId")
          .addSelect("asset.mime_type", "mimeType")
          .addSelect("asset.size_bytes", "sizeBytes")
          .addSelect("asset.sha256", "sha256")
          .addSelect("asset.storage_key", "storageKey")
          .addSelect(
            `to_char(link.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
            "createdAt",
          )
          .where(
            "link.tenant_id = :tenant AND link.visit_id = :visit AND link.deleted_at IS NULL AND asset.status = :status",
            { tenant: s.tenant, visit: visitId, status: "active" },
          )
          .andWhere("link.operation_id IS NULL AND link.purpose = :purpose", {
            purpose: "intake",
          })
          .orderBy("link.id", "ASC");
        if (linkId) query.andWhere("link.id = :id", { id: linkId });
        const rows = await query.getRawMany<Stored & { sizeBytes: string }>();
        return rows.map((row) => {
          const sizeBytes = Number(row.sizeBytes);
          if (
            !keyPattern.test(row.storageKey) ||
            !["image/png", "image/jpeg"].includes(row.mimeType) ||
            !Number.isSafeInteger(sizeBytes) ||
            sizeBytes < 1 ||
            sizeBytes > MAX_MEDIA_BYTES ||
            !/^[a-f0-9]{64}$/.test(row.sha256)
          )
            throw new VisitMediaAccessError("unavailable");
          return { ...row, mimeType: row.mimeType as MediaType, sizeBytes };
        });
      },
    );
  }

  async list(
    s: VisitMediaSelection,
    visitId: string,
  ): Promise<{ items: VisitMediaSummary[] }> {
    const rows = await this.records(s, visitId);
    return {
      items: rows.map((row) => ({
        id: row.id,
        version: row.version,
        visitId: row.visitId,
        assetId: row.assetId,
        mimeType: row.mimeType,
        sizeBytes: row.sizeBytes,
        sha256: row.sha256,
        createdAt: row.createdAt,
      })),
    };
  }

  async content(s: VisitMediaSelection, visitId: string, linkId: string) {
    const [row] = await this.records(s, visitId, linkId);
    if (!row) throw new VisitMediaAccessError("not_found");
    try {
      const bytes = await (await this.storage()).read(row.storageKey);
      if (
        bytes.length !== row.sizeBytes ||
        createHash("sha256").update(bytes).digest("hex") !== row.sha256
      )
        throw new Error("integrity");
      await this.validator.validate(row.mimeType, bytes);
      return { bytes, mimeType: row.mimeType };
    } catch {
      throw new VisitMediaAccessError("unavailable");
    }
  }
}
