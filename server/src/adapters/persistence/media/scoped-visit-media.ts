import { createHash } from "node:crypto";
import { EntityManager, IsNull } from "typeorm";
import { StaffContextService } from "../../../application/staff-context/service";
import {
  OperationMediaUploadTarget,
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
  permissionWriteContext,
} from "../permissions/orm-permission-security";
import { withStaffContextRead } from "../staff-context/read";
import { withStaffContextWrite } from "../staff-context/write";
import { OrmVisitMediaUploadCatalog } from "./orm-visit-media-upload-catalog";
import { keyPattern } from "./media-lock";
import {
  activeMediaOperation,
  hasOperationImage,
} from "./operation-media.repository";

type Stored = VisitMediaSummary & { storageKey: string };

export class ScopedVisitMedia implements VisitMediaAccess {
  constructor(
    private readonly context: StaffContextService,
    private readonly source: ScopedDataSource<"tenant">,
    private readonly storage: () => Promise<MediaStorage>,
    private readonly validator: MediaContentValidator,
  ) {}

  private writeForVisit<T>(
    s: VisitMediaSelection,
    visitId: string,
    permission: "media.add" | "media.void_open",
    action: string,
    work: (manager: EntityManager) => Promise<T>,
  ) {
    return withStaffContextWrite(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      action,
      async (manager) => {
        await lockTenantAdministration(manager, s.tenant);
        await assertStaffSession(manager, tokenHash(s.token)!);
        if (
          !(await permissionAllowed(manager, "visit.read")) ||
          !(await permissionAllowed(manager, permission, s.location))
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
        return work(manager);
      },
    );
  }

  async authorizeUpload(
    s: VisitMediaSelection,
    visitId: string,
    target?: OperationMediaUploadTarget,
  ): Promise<void> {
    await this.writeForVisit(
      s,
      visitId,
      "media.add",
      "media.add",
      async (manager) => {
        if (
          target?.kind === "new_free" &&
          !(await permissionAllowed(manager, "operation.create", s.location))
        )
          throw new VisitMediaAccessError("forbidden");
        if (
          target?.kind === "operation" &&
          !(await activeMediaOperation(
            manager,
            s.tenant,
            visitId,
            target.operationId,
          ))
        )
          throw new VisitMediaAccessError("not_found");
      },
    );
  }

  async upload(
    s: VisitMediaSelection,
    visitId: string,
    key: string,
    mime: string,
    bytes: Buffer,
    target?: OperationMediaUploadTarget,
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
      target,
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

  link(
    s: VisitMediaSelection,
    visitId: string,
    operationId: string,
    sourceLinkId: string,
  ) {
    return this.writeForVisit(
      s,
      visitId,
      "media.add",
      "media.link",
      async (manager) => {
        if (
          !(await activeMediaOperation(manager, s.tenant, visitId, operationId))
        )
          throw new VisitMediaAccessError("not_found");
        const links = getVerifiedRepository(manager, VisitMediaEntity);
        const source = await links.findOneBy({
          tenantId: s.tenant,
          visitId,
          id: sourceLinkId,
          deletedAt: IsNull(),
        });
        if (
          !source ||
          (source.operationId !== null &&
            !(await activeMediaOperation(
              manager,
              s.tenant,
              visitId,
              source.operationId,
            )))
        )
          throw new VisitMediaAccessError("not_found");
        const asset = await getVerifiedRepository(
          manager,
          MediaAssetEntity,
        ).findOneBy({
          tenantId: s.tenant,
          id: source.assetId,
          status: "active",
        });
        if (!asset || !["image/png", "image/jpeg"].includes(asset.mimeType))
          throw new VisitMediaAccessError("not_found");
        const existing = await links.findOneBy({
          tenantId: s.tenant,
          visitId,
          operationId,
          assetId: source.assetId,
          deletedAt: IsNull(),
        });
        if (existing) return { id: existing.id, version: existing.version };
        const { actor, eventTime } = await permissionWriteContext(manager);
        await assertStaffSession(manager, tokenHash(s.token)!);
        const link = await links.save(
          links.create({
            tenantId: s.tenant,
            visitId,
            operationId,
            assetId: source.assetId,
            purpose: "operation",
            createdAt: eventTime,
            createdBy: actor,
          }),
        );
        return { id: link.id, version: link.version };
      },
    );
  }

  voidLink(
    s: VisitMediaSelection,
    visitId: string,
    operationId: string,
    linkId: string,
    version: string,
  ) {
    return this.writeForVisit(
      s,
      visitId,
      "media.void_open",
      "media.void_open",
      async (manager) => {
        const operation = await activeMediaOperation(
          manager,
          s.tenant,
          visitId,
          operationId,
        );
        if (!operation) throw new VisitMediaAccessError("not_found");
        const links = getVerifiedRepository(manager, VisitMediaEntity);
        const link = await links.findOneBy({
          tenantId: s.tenant,
          visitId,
          operationId,
          id: linkId,
          deletedAt: IsNull(),
        });
        if (!link) throw new VisitMediaAccessError("not_found");
        if (link.version !== version)
          throw new VisitMediaAccessError("conflict");
        if (
          operation.kind === "free" &&
          !operation.note &&
          !(await hasOperationImage(
            manager,
            s.tenant,
            visitId,
            operationId,
            link.id,
          ))
        )
          throw new VisitMediaAccessError("conflict");
        const { actor, eventTime } = await permissionWriteContext(manager);
        await assertStaffSession(manager, tokenHash(s.token)!);
        link.version = (BigInt(link.version) + 1n).toString();
        link.deletedAt = eventTime;
        link.deletedBy = actor;
        link.updatedAt = eventTime;
        link.updatedBy = actor;
        await links.save(link);
        return { id: link.id, version: link.version };
      },
    );
  }

  private async records(
    s: VisitMediaSelection,
    visitId: string,
    linkId?: string,
    operationId?: string,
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
        if (
          operationId &&
          !(await activeMediaOperation(manager, s.tenant, visitId, operationId))
        )
          throw new VisitMediaAccessError("not_found");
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
          .orderBy("link.id", "ASC");
        if (operationId)
          query.andWhere("link.operationId = :operationId", { operationId });
        else
          query.andWhere(
            "link.operation_id IS NULL AND link.purpose = :purpose",
            {
              purpose: "intake",
            },
          );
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
    operationId?: string,
  ): Promise<{ items: VisitMediaSummary[] }> {
    const rows = await this.records(s, visitId, undefined, operationId);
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
        ...(operationId === undefined ? {} : { operationId }),
      })),
    };
  }

  async content(
    s: VisitMediaSelection,
    visitId: string,
    linkId: string,
    operationId?: string,
  ) {
    const [row] = await this.records(s, visitId, linkId, operationId);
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
