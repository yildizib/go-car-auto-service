import { EntityManager, IsNull } from "typeorm";
import { PermissionKey } from "../../../domain/permissions/catalog";
import {
  normalizeChecklist,
  normalizeFreeOperation,
  normalizeFreeOperationUpdate,
  normalizeOperation,
  OperationFailure,
  OperationInvalid,
} from "../../../application/operations/service";
import {
  ChecklistEdit,
  OperationEdit,
  OperationPartChange,
} from "../../../ports/operations";
import { ServiceVisitEntity } from "../orm/service-visit.entity";
import { hasOperationImage } from "../media/operation-media.repository";
import { getVerifiedRepository } from "../orm/tenant-scope";
import {
  ChecklistTemplateEntity,
  OperationChecklistItemEntity,
  OperationPartEntity,
  ServiceOperationEntity,
  TemplateItemEntity,
  TemplateRevisionEntity,
} from "../orm/work-media.entity";
import {
  lockTenantAdministration,
  permissionAllowed,
  permissionWriteContext,
} from "../permissions/orm-permission-security";

const utc = (column: string) =>
  `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export class OperationRepository {
  constructor(
    private readonly manager: EntityManager,
    private readonly tenant: string,
    private readonly location: string,
    private readonly assertSession?: () => Promise<void>,
  ) {}

  private async assertWriteSession() {
    if (!this.assertSession)
      throw new Error("Write session assertion required");
    await this.assertSession();
  }

  private async readPermission() {
    if (!(await permissionAllowed(this.manager, "visit.read")))
      throw new OperationFailure("forbidden");
  }

  private async writeVisit(visitId: string, permissions: PermissionKey[]) {
    const ctx = await permissionWriteContext(this.manager);
    await lockTenantAdministration(this.manager, this.tenant);
    await this.assertWriteSession();
    await this.readPermission();
    for (const permission of permissions)
      if (!(await permissionAllowed(this.manager, permission, this.location)))
        throw new OperationFailure("forbidden");
    const visits = getVerifiedRepository(this.manager, ServiceVisitEntity);
    const visible = await visits.findOneBy({
      tenantId: this.tenant,
      id: visitId,
    });
    if (!visible) throw new OperationFailure("not_found");
    if (visible.locationId !== this.location)
      throw new OperationFailure("forbidden");
    const visit = await visits.findOne({
      where: { tenantId: this.tenant, id: visitId },
      lock: { mode: "pessimistic_write" },
    });
    if (!visit) throw new OperationFailure("not_found");
    if (visit.locationId !== this.location)
      throw new OperationFailure("forbidden");
    if (visit.status !== "open") throw new OperationFailure("conflict");
    return ctx;
  }

  private async operation(
    visitId: string,
    operationId: string,
    lock = false,
    missing: "not_found" | "conflict" = "not_found",
  ) {
    const operation = await getVerifiedRepository(
      this.manager,
      ServiceOperationEntity,
    ).findOne({
      where: {
        tenantId: this.tenant,
        visitId,
        id: operationId,
        deletedAt: IsNull(),
      },
      ...(lock ? { lock: { mode: "pessimistic_write" as const } } : {}),
    });
    if (!operation) throw new OperationFailure(missing);
    return operation;
  }

  private async view(visitId: string, operationId: string) {
    const operation = await this.operationProjection()
      .where("o.tenantId = :tenant AND o.visitId = :visit AND o.id = :id", {
        tenant: this.tenant,
        visit: visitId,
        id: operationId,
      })
      .andWhere("o.deletedAt IS NULL")
      .getRawOne();
    if (!operation) throw new OperationFailure("not_found");
    if (operation.kind === "free") return { operation, items: [] };
    const items = await getVerifiedRepository(
      this.manager,
      OperationChecklistItemEntity,
    )
      .createQueryBuilder("i")
      .select("i.id", "id")
      .addSelect("i.tenantId", "tenantId")
      .addSelect("i.operationId", "operationId")
      .addSelect("i.templateItemId", "templateItemId")
      .addSelect("i.sortOrder", "sortOrder")
      .addSelect("i.labelTrSnapshot", "labelTrSnapshot")
      .addSelect("i.labelEnSnapshot", "labelEnSnapshot")
      .addSelect("i.labelEsSnapshot", "labelEsSnapshot")
      .addSelect("i.status", "status")
      .addSelect("i.notApplicableReason", "notApplicableReason")
      .addSelect("i.version", "version")
      .addSelect(utc("i.createdAt"), "createdAt")
      .addSelect("i.createdBy", "createdBy")
      .addSelect(utc("i.updatedAt"), "updatedAt")
      .addSelect("i.updatedBy", "updatedBy")
      .where("i.tenantId = :tenant AND i.operationId = :id", {
        tenant: this.tenant,
        id: operationId,
      })
      .orderBy("i.sortOrder", "ASC")
      .addOrderBy("i.id", "ASC")
      .getRawMany();
    return { operation, items };
  }

  private operationProjection() {
    return getVerifiedRepository(this.manager, ServiceOperationEntity)
      .createQueryBuilder("o")
      .select("o.id", "id")
      .addSelect("o.tenantId", "tenantId")
      .addSelect("o.visitId", "visitId")
      .addSelect("o.templateRevisionId", "templateRevisionId")
      .addSelect("o.kind", "kind")
      .addSelect("o.title", "title")
      .addSelect("o.note", "note")
      .addSelect("o.version", "version")
      .addSelect(utc("o.createdAt"), "createdAt")
      .addSelect("o.createdBy", "createdBy")
      .addSelect(utc("o.updatedAt"), "updatedAt")
      .addSelect("o.updatedBy", "updatedBy")
      .addSelect(utc("o.deletedAt"), "deletedAt")
      .addSelect("o.deletedBy", "deletedBy");
  }

  async list(visitId: string) {
    await this.readPermission();
    const visit = await getVerifiedRepository(
      this.manager,
      ServiceVisitEntity,
    ).findOneBy({ tenantId: this.tenant, id: visitId });
    if (!visit) throw new OperationFailure("not_found");
    return this.operationProjection()
      .where("o.tenantId = :tenant AND o.visitId = :visit", {
        tenant: this.tenant,
        visit: visitId,
      })
      .andWhere("o.deletedAt IS NULL")
      .orderBy("o.id", "ASC")
      .getRawMany();
  }

  async detail(visitId: string, operationId: string) {
    await this.readPermission();
    return this.view(visitId, operationId);
  }
  async voidOperation(visitId: string, id: string, version: string) {
    const ctx = await this.writeVisit(visitId, ["operation.void_open"]);
    const operation = await this.operation(visitId, id, true);
    if (operation.version !== version) throw new OperationFailure("conflict");
    await this.assertWriteSession();
    operation.deletedAt = ctx.eventTime;
    operation.deletedBy = ctx.actor;
    operation.updatedAt = ctx.eventTime;
    operation.updatedBy = ctx.actor;
    operation.version = (BigInt(operation.version) + 1n).toString();
    await getVerifiedRepository(this.manager, ServiceOperationEntity).save(
      operation,
    );
    return { id, version: operation.version };
  }
  private scopedOperations() {
    return this.operationProjection()
      .innerJoin(
        ServiceVisitEntity,
        "v",
        "v.tenantId = o.tenantId AND v.id = o.visitId",
      )
      .addSelect("v.locationId", "locationId")
      .where("o.tenantId = :tenant AND v.locationId = :location", {
        tenant: this.tenant,
        location: this.location,
      });
  }
  async listVoidedOperations(limit: number, offset: number) {
    await this.requireOperationTrashAccess();
    return this.scopedOperations()
      .andWhere("o.deletedAt IS NOT NULL")
      .orderBy("o.deletedAt", "DESC")
      .addOrderBy("o.id", "DESC")
      .limit(limit)
      .offset(offset)
      .getRawMany();
  }
  async voidedOperation(id: string) {
    await this.requireOperationTrashAccess();
    const operation = await this.scopedOperations()
      .andWhere("o.id = :id AND o.deletedAt IS NOT NULL", { id })
      .getRawOne();
    if (!operation) throw new OperationFailure("not_found");
    return operation;
  }
  async restoreOperation(id: string, version: string) {
    await this.requireOperationTrashAccess();
    if (
      !(await permissionAllowed(this.manager, "trash.restore", this.location))
    )
      throw new OperationFailure("forbidden");
    const target = await this.scopedOperations()
      .andWhere("o.id = :id", { id })
      .getRawOne<{ visitId: string }>();
    if (!target) throw new OperationFailure("not_found");
    const { visitId } = target;
    const ctx = await this.writeVisit(visitId, [
      "operation.void_open",
      "trash.read",
      "trash.restore",
    ]);
    const operations = getVerifiedRepository(
      this.manager,
      ServiceOperationEntity,
    );
    const operation = await operations.findOne({
      where: { tenantId: this.tenant, visitId, id },
      lock: { mode: "pessimistic_write" },
    });
    if (!operation?.deletedAt || operation.version !== version)
      throw new OperationFailure("conflict");
    if (
      operation.kind === "free" &&
      !operation.note?.trim() &&
      !(await hasOperationImage(this.manager, this.tenant, visitId, id))
    )
      throw new OperationFailure("conflict");
    await this.assertWriteSession();
    operation.deletedAt = null;
    operation.deletedBy = null;
    operation.updatedAt = ctx.eventTime;
    operation.updatedBy = ctx.actor;
    operation.version = (BigInt(operation.version) + 1n).toString();
    await operations.save(operation);
    return { id, version: operation.version };
  }

  private partProjection() {
    return getVerifiedRepository(this.manager, OperationPartEntity)
      .createQueryBuilder("p")
      .select("p.id", "id")
      .addSelect("p.operationId", "operationId")
      .addSelect("p.partName", "name")
      .addSelect("p.partCode", "code")
      .addSelect("p.quantity", "quantity")
      .addSelect("p.version", "version")
      .addSelect(utc("p.created_at"), "createdAt")
      .addSelect("p.createdBy", "createdBy")
      .addSelect(utc("p.updated_at"), "updatedAt")
      .addSelect("p.updatedBy", "updatedBy");
  }
  private activeParts(operationId: string) {
    return this.partProjection()
      .where("p.tenantId = :tenant AND p.operationId = :operationId", {
        tenant: this.tenant,
        operationId,
      })
      .andWhere("p.deletedAt IS NULL");
  }
  private async requireOperationTrashAccess() {
    await this.readPermission();
    for (const key of ["trash.read", "operation.void_open"] as const)
      if (!(await permissionAllowed(this.manager, key, this.location)))
        throw new OperationFailure("forbidden");
  }
  private scopedParts() {
    return this.partProjection()
      .innerJoin(
        ServiceOperationEntity,
        "o",
        "o.id = p.operationId AND o.tenantId = p.tenantId",
      )
      .innerJoin(
        ServiceVisitEntity,
        "v",
        "v.id = o.visitId AND v.tenantId = o.tenantId",
      )
      .addSelect("v.id", "visitId")
      .addSelect("v.locationId", "locationId")
      .addSelect(utc("p.deleted_at"), "deletedAt")
      .addSelect("p.deletedBy", "deletedBy")
      .where("p.tenantId = :tenant AND v.locationId = :location", {
        tenant: this.tenant,
        location: this.location,
      });
  }
  async listVoidedParts(limit: number, offset: number) {
    await this.requireOperationTrashAccess();
    return this.scopedParts()
      .andWhere("p.deletedAt IS NOT NULL")
      .orderBy("p.deletedAt", "DESC")
      .addOrderBy("p.id", "DESC")
      .limit(limit)
      .offset(offset)
      .getRawMany();
  }
  async voidedPart(id: string) {
    await this.requireOperationTrashAccess();
    const part = await this.scopedParts()
      .andWhere("p.id = :id AND p.deletedAt IS NOT NULL", { id })
      .getRawOne();
    if (!part) throw new OperationFailure("not_found");
    return part;
  }
  async restorePart(id: string, version: string) {
    await this.requireOperationTrashAccess();
    if (
      !(await permissionAllowed(this.manager, "trash.restore", this.location))
    )
      throw new OperationFailure("forbidden");
    const target = await this.scopedParts()
      .andWhere("p.id = :id", { id })
      .getRawOne<{ visitId: string; operationId: string }>();
    if (!target) throw new OperationFailure("not_found");
    const { visitId, operationId } = target;
    const ctx = await this.writeVisit(visitId, [
      "trash.read",
      "trash.restore",
      "operation.void_open",
    ]);
    await this.operation(visitId, operationId, true, "conflict");
    const parts = getVerifiedRepository(this.manager, OperationPartEntity);
    const part = await parts.findOne({
      where: { id, operationId, tenantId: this.tenant },
      lock: { mode: "pessimistic_write" },
    });
    if (!part || !part.deletedAt || part.version !== version)
      throw new OperationFailure("conflict");
    await this.assertWriteSession();
    part.deletedAt = null;
    part.deletedBy = null;
    part.updatedAt = ctx.eventTime;
    part.updatedBy = ctx.actor;
    part.version = (BigInt(part.version) + 1n).toString();
    await parts.save(part);
    return this.activeParts(operationId)
      .andWhere("p.id = :id", { id })
      .getRawOne();
  }

  async listParts(
    visitId: string,
    operationId: string,
    limit: number,
    offset: number,
  ) {
    await this.readPermission();
    await this.operation(visitId, operationId);
    return this.activeParts(operationId)
      .orderBy("p.id", "ASC")
      .limit(limit)
      .offset(offset)
      .getRawMany();
  }

  async changePart(
    visitId: string,
    operationId: string,
    change: OperationPartChange,
  ) {
    const permission =
      change.kind === "void" ? "operation.void_open" : "operation.update_open";
    const ctx = await this.writeVisit(visitId, [permission]);
    await this.operation(visitId, operationId, true);
    const parts = getVerifiedRepository(this.manager, OperationPartEntity);
    await this.assertWriteSession();
    if (change.kind === "add") {
      const part = await parts.save(
        parts.create({
          tenantId: this.tenant,
          operationId,
          partName: change.value.name,
          partCode: change.value.code ?? null,
          quantity: change.value.quantity,
          createdAt: ctx.eventTime,
          createdBy: ctx.actor,
        }),
      );
      return this.activeParts(operationId)
        .andWhere("p.id = :id", { id: part.id })
        .getRawOne();
    }

    const part = await parts.findOne({
      where: {
        id: change.id,
        operationId,
        tenantId: this.tenant,
        deletedAt: IsNull(),
      },
      lock: { mode: "pessimistic_write" },
    });
    if (!part) throw new OperationFailure("not_found");
    if (part.version !== change.version) throw new OperationFailure("conflict");
    part.version = (BigInt(part.version) + 1n).toString();
    part.updatedAt = ctx.eventTime;
    part.updatedBy = ctx.actor;
    if (change.kind === "void") {
      part.deletedAt = ctx.eventTime;
      part.deletedBy = ctx.actor;
      await parts.save(part);
      return { id: part.id, version: part.version };
    }
    part.partName = change.value.name;
    part.partCode = change.value.code ?? null;
    part.quantity = change.value.quantity;
    await parts.save(part);
    return this.activeParts(operationId)
      .andWhere("p.id = :id", { id: part.id })
      .getRawOne();
  }

  async create(visitId: string, revisionId: string, input: OperationEdit) {
    const value = normalizeOperation(input);
    const ctx = await this.writeVisit(visitId, [
      "operation.create",
      "checklist.apply",
    ]);
    const revision = await getVerifiedRepository(
      this.manager,
      TemplateRevisionEntity,
    ).findOneBy({
      tenantId: this.tenant,
      id: revisionId,
      status: "published",
      deletedAt: IsNull(),
    });
    if (!revision) throw new OperationFailure("not_found");
    const template = await getVerifiedRepository(
      this.manager,
      ChecklistTemplateEntity,
    ).findOneBy({
      tenantId: this.tenant,
      id: revision.templateId,
      deletedAt: IsNull(),
    });
    if (!template) throw new OperationFailure("not_found");
    const source = await getVerifiedRepository(
      this.manager,
      TemplateItemEntity,
    ).find({
      where: { tenantId: this.tenant, revisionId, deletedAt: IsNull() },
      order: { sortOrder: "ASC", id: "ASC" },
    });
    if (!source.length) throw new OperationFailure("conflict");
    const operations = getVerifiedRepository(
      this.manager,
      ServiceOperationEntity,
    );
    await this.assertWriteSession();
    const operation = await operations.save(
      operations.create({
        tenantId: this.tenant,
        visitId,
        templateRevisionId: revisionId,
        kind: "maintenance",
        note: value.note ?? null,
        createdAt: ctx.eventTime,
        createdBy: ctx.actor,
      }),
    );
    const items = getVerifiedRepository(
      this.manager,
      OperationChecklistItemEntity,
    );
    for (const item of source) {
      await items.save(
        items.create({
          tenantId: this.tenant,
          operationId: operation.id,
          templateItemId: item.id,
          sortOrder: item.sortOrder,
          labelTrSnapshot: item.labelTr,
          labelEnSnapshot: item.labelEn,
          labelEsSnapshot: item.labelEs,
          status: "pending",
          createdAt: ctx.eventTime,
          createdBy: ctx.actor,
        }),
      );
    }
    return this.view(visitId, operation.id);
  }

  async createFree(visitId: string, input: OperationEdit) {
    const ctx = await this.writeVisit(visitId, ["operation.create"]);
    const value = normalizeFreeOperation(input);
    const operations = getVerifiedRepository(
      this.manager,
      ServiceOperationEntity,
    );
    await this.assertWriteSession();
    const operation = await operations.save(
      operations.create({
        tenantId: this.tenant,
        visitId,
        kind: "free",
        templateRevisionId: null,
        ...value,
        createdAt: ctx.eventTime,
        createdBy: ctx.actor,
      }),
    );
    return this.view(visitId, operation.id);
  }

  async update(
    visitId: string,
    operationId: string,
    version: string,
    input: OperationEdit,
  ) {
    const ctx = await this.writeVisit(visitId, ["operation.update_open"]);
    const operation = await this.operation(visitId, operationId, true);
    if (operation.version !== version) throw new OperationFailure("conflict");
    const value =
      operation.kind === "free"
        ? normalizeFreeOperationUpdate(input)
        : normalizeOperation(input);
    if (
      operation.kind === "free" &&
      value.note === null &&
      !(await hasOperationImage(
        this.manager,
        this.tenant,
        visitId,
        operationId,
      ))
    ) {
      throw new OperationInvalid();
    }
    await this.assertWriteSession();
    Object.assign(operation, value);
    operation.version = (BigInt(operation.version) + 1n).toString();
    operation.updatedAt = ctx.eventTime;
    operation.updatedBy = ctx.actor;
    await getVerifiedRepository(this.manager, ServiceOperationEntity).save(
      operation,
    );
    return this.view(visitId, operationId);
  }

  async updateItem(
    visitId: string,
    operationId: string,
    operationVersion: string,
    itemId: string,
    itemVersion: string,
    input: ChecklistEdit,
  ) {
    const value = normalizeChecklist(input);
    const ctx = await this.writeVisit(visitId, ["checklist.update"]);
    const operation = await this.operation(visitId, operationId, true);
    if (
      operation.version !== operationVersion ||
      operation.kind !== "maintenance"
    )
      throw new OperationFailure("conflict");
    const items = getVerifiedRepository(
      this.manager,
      OperationChecklistItemEntity,
    );
    const item = await items.findOne({
      where: { tenantId: this.tenant, operationId, id: itemId },
      lock: { mode: "pessimistic_write" },
    });
    if (!item) throw new OperationFailure("not_found");
    if (item.version !== itemVersion) throw new OperationFailure("conflict");
    await this.assertWriteSession();
    item.status = value.status;
    item.notApplicableReason = value.notApplicableReason ?? null;
    item.version = (BigInt(item.version) + 1n).toString();
    item.updatedAt = ctx.eventTime;
    item.updatedBy = ctx.actor;
    await items.save(item);
    operation.version = (BigInt(operation.version) + 1n).toString();
    operation.updatedAt = ctx.eventTime;
    operation.updatedBy = ctx.actor;
    await getVerifiedRepository(this.manager, ServiceOperationEntity).save(
      operation,
    );
    return this.view(visitId, operationId);
  }
}
