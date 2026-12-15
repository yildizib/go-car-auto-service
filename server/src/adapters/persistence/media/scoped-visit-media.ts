import { createHash } from "node:crypto";
import { EntityManager, In, IsNull } from "typeorm";
import { StaffContextService } from "../../../application/staff-context/service";
import {
  DeletedMediaLink,
  OperationMediaUploadTarget,
  VisitMediaAccess,
  VisitMediaAccessError,
  VisitMediaSelection,
  VisitMediaSummary,
  VisitMediaUpload,
} from "../../../application/media/visit-media-upload";
import { PermissionKey } from "../../../domain/permissions/catalog";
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
    target: string | ((manager: EntityManager) => Promise<string>),
    permissions: readonly PermissionKey[],
    action: string,
    work: (manager: EntityManager, visitId: string) => Promise<T>,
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
        await this.requirePermissions(manager, s.location, permissions);
        const visitId =
          typeof target === "string" ? target : await target(manager);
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
        return work(manager, visitId);
      },
    );
  }
  private async requirePermissions(
    manager: EntityManager,
    location: string,
    permissions: readonly PermissionKey[],
  ) {
    if (!(await permissionAllowed(manager, "visit.read")))
      throw new VisitMediaAccessError("forbidden");
    for (const key of permissions)
      if (!(await permissionAllowed(manager, key, location)))
        throw new VisitMediaAccessError("forbidden");
  }

  async authorizeUpload(
    s: VisitMediaSelection,
    visitId: string,
    target?: OperationMediaUploadTarget,
  ): Promise<void> {
    await this.writeForVisit(
      s,
      visitId,
      ["media.add"],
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
      ["media.add"],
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
      ["media.void_open"],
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
  private scopedOperationLinks(
    manager: EntityManager,
    { tenant, location }: VisitMediaSelection,
  ) {
    return getVerifiedRepository(manager, VisitMediaEntity)
      .createQueryBuilder("link")
      .innerJoin(
        ServiceVisitEntity,
        "v",
        "v.tenantId = link.tenantId AND v.id = link.visitId",
      )
      .where("link.tenantId = :tenant AND v.locationId = :location", {
        tenant,
        location,
      })
      .andWhere("link.operationId IS NOT NULL AND link.purpose = :purpose", {
        purpose: "operation",
      });
  }
  private readDeletedLinks<T>(
    s: VisitMediaSelection,
    read: (
      query: ReturnType<ScopedVisitMedia["scopedOperationLinks"]>,
    ) => Promise<T>,
  ) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      async (manager) => {
        await this.requirePermissions(manager, s.location, [
          "media.void_open",
          "trash.read",
        ]);
        return read(
          this.scopedOperationLinks(manager, s)
            .select("link.id", "id")
            .addSelect("link.version", "version")
            .addSelect("link.visitId", "visitId")
            .addSelect("v.locationId", "locationId")
            .addSelect("link.operationId", "operationId")
            .addSelect("link.assetId", "assetId")
            .addSelect(
              `to_char(link.deleted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
              "deletedAt",
            )
            .addSelect("link.deletedBy", "deletedBy")
            .andWhere("link.deletedAt IS NOT NULL"),
        );
      },
    );
  }
  async listDeletedLinks(
    s: VisitMediaSelection,
    limit: number,
    offset: number,
  ) {
    const items = await this.readDeletedLinks(s, (query) =>
      query
        .orderBy("link.deletedAt", "DESC")
        .addOrderBy("link.id", "DESC")
        .limit(limit)
        .offset(offset)
        .getRawMany<DeletedMediaLink>(),
    );
    return { items };
  }
  async deletedLink(s: VisitMediaSelection, id: string) {
    const link = await this.readDeletedLinks(s, (query) =>
      query.andWhere("link.id = :id", { id }).getRawOne<DeletedMediaLink>(),
    );
    if (!link) throw new VisitMediaAccessError("not_found");
    return link;
  }
  restoreLink(s: VisitMediaSelection, id: string, version: string) {
    return this.writeForVisit(
      s,
      async (manager) => {
        const target = await this.scopedOperationLinks(manager, s)
          .select("link.visitId", "visitId")
          .andWhere("link.id = :id", { id })
          .getRawOne<{ visitId: string }>();
        if (!target) throw new VisitMediaAccessError("not_found");
        return target.visitId;
      },
      ["media.void_open", "trash.read", "trash.restore"],
      "media.restore",
      async (manager, visitId) => {
        const links = getVerifiedRepository(manager, VisitMediaEntity);
        const link = await links.findOne({
          where: { tenantId: s.tenant, visitId, id, purpose: "operation" },
          lock: { mode: "pessimistic_write" },
        });
        if (!link?.deletedAt || !link.operationId || link.version !== version)
          throw new VisitMediaAccessError("conflict");
        const operation = await activeMediaOperation(
          manager,
          s.tenant,
          visitId,
          link.operationId,
        );
        const asset = await getVerifiedRepository(
          manager,
          MediaAssetEntity,
        ).findOne({
          where: {
            tenantId: s.tenant,
            id: link.assetId,
            status: "active",
            mimeType: In(["image/png", "image/jpeg"]),
          },
          lock: { mode: "pessimistic_read" },
        });
        if (
          !operation ||
          !asset ||
          (await links.existsBy({
            tenantId: s.tenant,
            visitId,
            operationId: link.operationId,
            assetId: link.assetId,
            deletedAt: IsNull(),
          }))
        )
          throw new VisitMediaAccessError("conflict");
        const { actor, eventTime } = await permissionWriteContext(manager);
        await assertStaffSession(manager, tokenHash(s.token)!);
        link.deletedAt = null;
        link.deletedBy = null;
        link.updatedAt = eventTime;
        link.updatedBy = actor;
        link.version = (BigInt(link.version) + 1n).toString();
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
