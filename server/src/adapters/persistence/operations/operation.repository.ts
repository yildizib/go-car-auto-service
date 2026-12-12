import { EntityManager, IsNull } from "typeorm";
import { PermissionKey } from "../../../domain/permissions/catalog";
import {
  normalizeChecklist,
  normalizeOperation,
  OperationFailure,
} from "../../../application/operations/service";
import { ChecklistEdit, OperationEdit } from "../../../ports/operations";
import { ServiceVisitEntity } from "../orm/service-visit.entity";
import { getVerifiedRepository } from "../orm/tenant-scope";
import {
  ChecklistTemplateEntity,
  OperationChecklistItemEntity,
  ServiceOperationEntity,
  TemplateItemEntity,
  TemplateRevisionEntity,
} from "../orm/work-media.entity";
import {
  lockTenantAdministration,
  permissionAllowed,
  permissionWriteContext,
} from "../permissions/orm-permission-security";

export class OperationRepository {
  constructor(
    private readonly manager: EntityManager,
    private readonly tenant: string,
    private readonly location: string,
  ) {}

  private async readPermission() {
    if (!(await permissionAllowed(this.manager, "visit.read")))
      throw new OperationFailure("forbidden");
  }

  private async writeVisit(visitId: string, permissions: PermissionKey[]) {
    const ctx = await permissionWriteContext(this.manager);
    await lockTenantAdministration(this.manager, this.tenant);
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

  private async operation(visitId: string, operationId: string, lock = false) {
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
    if (!operation) throw new OperationFailure("not_found");
    return operation;
  }

  private async view(visitId: string, operationId: string) {
    const operation = await this.operation(visitId, operationId);
    const items = await getVerifiedRepository(
      this.manager,
      OperationChecklistItemEntity,
    ).find({
      where: { tenantId: this.tenant, operationId },
      order: { sortOrder: "ASC", id: "ASC" },
    });
    return { operation, items };
  }

  async list(visitId: string) {
    await this.readPermission();
    const visit = await getVerifiedRepository(
      this.manager,
      ServiceVisitEntity,
    ).findOneBy({ tenantId: this.tenant, id: visitId });
    if (!visit) throw new OperationFailure("not_found");
    return getVerifiedRepository(this.manager, ServiceOperationEntity).find({
      where: { tenantId: this.tenant, visitId, deletedAt: IsNull() },
      order: { id: "ASC" },
    });
  }

  async detail(visitId: string, operationId: string) {
    await this.readPermission();
    return this.view(visitId, operationId);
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

  async update(
    visitId: string,
    operationId: string,
    version: string,
    input: OperationEdit,
  ) {
    const value = normalizeOperation(input);
    const ctx = await this.writeVisit(visitId, ["operation.update_open"]);
    const operation = await this.operation(visitId, operationId, true);
    if (operation.kind !== "maintenance")
      throw new OperationFailure("not_found");
    if (operation.version !== version) throw new OperationFailure("conflict");
    operation.note = value.note ?? null;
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
