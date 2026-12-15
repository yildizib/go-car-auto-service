import { TemplateFailure } from "../../../application/templates/service";
import {
  TemplateDraft as Draft,
  TemplateLabels as Labels,
} from "../../../ports/templates";
import { EntityManager, IsNull, Not } from "typeorm";
import { getVerifiedRepository } from "../orm/tenant-scope";
import {
  lockTenantAdministration,
  permissionAllowed,
  permissionWriteContext,
} from "../permissions/orm-permission-security";
import {
  AuditEventEntity,
  ChecklistTemplateEntity,
  TemplateItemEntity,
  TemplateRevisionEntity,
} from "../orm/work-media.entity";

function requireVersion(expected: string, actual: string): void {
  if (expected !== actual)
    throw new TemplateFailure("conflict", "Version conflict");
}

export async function authorizeTemplateWrite(
  manager: EntityManager,
  tenant: string,
  location: string,
) {
  await lockTenantAdministration(manager, tenant);
  if (!(await permissionAllowed(manager, "template.manage", location)))
    throw new TemplateFailure("forbidden");
  return permissionWriteContext(manager);
}

export async function authorizeTemplateRead(
  manager: EntityManager,
  location: string,
  published = false,
) {
  if (
    !(await permissionAllowed(
      manager,
      published ? "checklist.apply" : "template.manage",
      location,
    ))
  )
    throw new TemplateFailure("forbidden");
}
async function requireDraftTrashRead(manager: EntityManager, location: string) {
  if (!(await permissionAllowed(manager, "trash.read", location)))
    throw new TemplateFailure("forbidden");
}
export async function listDeletedDrafts(
  manager: EntityManager,
  tenant: string,
  location: string,
  limit: number,
  offset: number,
) {
  await requireDraftTrashRead(manager, location);
  return getVerifiedRepository(manager, TemplateRevisionEntity).find({
    where: { tenantId: tenant, status: "draft", deletedAt: Not(IsNull()) },
    order: { deletedAt: "DESC", id: "DESC" },
    take: limit,
    skip: offset,
  });
}
export async function deletedDraft(
  manager: EntityManager,
  tenant: string,
  location: string,
  id: string,
) {
  await requireDraftTrashRead(manager, location);
  const revision = await getVerifiedRepository(
    manager,
    TemplateRevisionEntity,
  ).findOneBy({
    tenantId: tenant,
    id,
    status: "draft",
    deletedAt: Not(IsNull()),
  });
  if (!revision) throw new TemplateFailure("not_found");
  return revision;
}
export async function restoreDraft(
  manager: EntityManager,
  tenant: string,
  location: string,
  id: string,
  version: string,
  verifySession: () => Promise<void>,
) {
  const ctx = await authorizeTemplateWrite(manager, tenant, location);
  await requireDraftTrashRead(manager, location);
  if (!(await permissionAllowed(manager, "trash.restore", location)))
    throw new TemplateFailure("forbidden");
  const revisions = getVerifiedRepository(manager, TemplateRevisionEntity);
  const revision = await revisions.findOne({
    where: { tenantId: tenant, id },
    lock: { mode: "pessimistic_write" },
  });
  if (!revision) throw new TemplateFailure("not_found");
  requireVersion(version, revision.version);
  if (revision.status !== "draft" || !revision.deletedAt)
    throw new TemplateFailure(
      "conflict",
      "Only deleted drafts can be restored",
    );
  const template = await getVerifiedRepository(
    manager,
    ChecklistTemplateEntity,
  ).findOneBy({
    tenantId: tenant,
    id: revision.templateId,
    deletedAt: IsNull(),
  });
  if (!template)
    throw new TemplateFailure("conflict", "The template is no longer active");
  const duplicate = await revisions.existsBy({
    tenantId: tenant,
    templateId: revision.templateId,
    revisionNo: revision.revisionNo,
    deletedAt: IsNull(),
  });
  if (duplicate)
    throw new TemplateFailure("conflict", "Revision number is already active");
  await verifySession();
  revision.deletedAt = null;
  revision.deletedBy = null;
  revision.updatedAt = ctx.eventTime;
  revision.updatedBy = ctx.actor;
  revision.version = (BigInt(revision.version) + 1n).toString();
  return revisions.save(revision);
}

export async function templateList(
  manager: EntityManager,
  tenant: string,
  limit: number,
  offset: number,
) {
  return getVerifiedRepository(manager, ChecklistTemplateEntity).find({
    where: { tenantId: tenant, deletedAt: IsNull() },
    order: { id: "ASC" },
    take: limit,
    skip: offset,
  });
}

export async function revisionDetail(
  manager: EntityManager,
  tenant: string,
  id: string,
  publishedOnly = false,
) {
  const revision = await getVerifiedRepository(
    manager,
    TemplateRevisionEntity,
  ).findOneBy({
    tenantId: tenant,
    id,
    deletedAt: IsNull(),
    ...(publishedOnly ? { status: "published" } : {}),
  });
  if (!revision) throw new TemplateFailure("not_found");
  const template = await getVerifiedRepository(
    manager,
    ChecklistTemplateEntity,
  ).findOneBy({
    tenantId: tenant,
    id: revision.templateId,
    deletedAt: IsNull(),
  });
  if (!template) throw new TemplateFailure("not_found");
  const items = await getVerifiedRepository(manager, TemplateItemEntity).find({
    where: { tenantId: tenant, revisionId: id, deletedAt: IsNull() },
    order: { sortOrder: "ASC", id: "ASC" },
  });
  const publication =
    revision.status === "published"
      ? await getVerifiedRepository(manager, AuditEventEntity).findOne({
          where: {
            tenantId: tenant,
            subjectType: "template_revision",
            subjectId: id,
            action: "template.publish",
          },
          order: { id: "ASC" },
        })
      : null;
  return {
    revision,
    template,
    items,
    publishedAt: publication?.createdAt.toISOString() ?? null,
  };
}

export async function revisionList(
  manager: EntityManager,
  tenant: string,
  templateId: string,
  limit: number,
  offset: number,
) {
  const template = await getVerifiedRepository(
    manager,
    ChecklistTemplateEntity,
  ).findOneBy({ tenantId: tenant, id: templateId, deletedAt: IsNull() });
  if (!template) throw new TemplateFailure("not_found");
  return getVerifiedRepository(manager, TemplateRevisionEntity).find({
    where: { tenantId: tenant, templateId, deletedAt: IsNull() },
    order: { revisionNo: "DESC", id: "DESC" },
    take: limit,
    skip: offset,
  });
}

export async function publishedChoices(
  manager: EntityManager,
  tenant: string,
  limit: number,
  offset: number,
) {
  return getVerifiedRepository(manager, TemplateRevisionEntity)
    .createQueryBuilder("revision")
    .innerJoin(
      ChecklistTemplateEntity,
      "template",
      "template.id = revision.template_id AND template.tenant_id = revision.tenant_id AND template.deleted_at IS NULL",
    )
    .where(
      "revision.tenant_id = :tenant AND revision.status = :status AND revision.deleted_at IS NULL",
      { tenant, status: "published" },
    )
    .orderBy("revision.id", "ASC")
    .take(limit)
    .skip(offset)
    .getMany();
}

export async function createTemplate(
  manager: EntityManager,
  tenant: string,
  location: string,
  code: string,
  draft: Draft,
) {
  const ctx = await authorizeTemplateWrite(manager, tenant, location);
  const repo = getVerifiedRepository(manager, ChecklistTemplateEntity);
  if (await repo.findOneBy({ tenantId: tenant, code, deletedAt: IsNull() }))
    throw new TemplateFailure("conflict", "Template code already exists");
  const template = await repo.save(
    repo.create({
      tenantId: tenant,
      code,
      status: "active",
      createdAt: ctx.eventTime,
      createdBy: ctx.actor,
    }),
  );
  const revision = await insertRevision(
    manager,
    tenant,
    template.id,
    1,
    draft,
    ctx,
  );
  return { template, revision };
}

type WriteContext = Awaited<ReturnType<typeof permissionWriteContext>>;
async function insertRevision(
  manager: EntityManager,
  tenant: string,
  templateId: string,
  revisionNo: number,
  draft: Draft,
  ctx: WriteContext,
) {
  const repo = getVerifiedRepository(manager, TemplateRevisionEntity);
  const revision = await repo.save(
    repo.create({
      tenantId: tenant,
      templateId,
      revisionNo,
      titleTr: draft.title.tr,
      titleEn: draft.title.en,
      titleEs: draft.title.es,
      suggestAtKm: draft.suggestAtKm,
      status: "draft",
      createdAt: ctx.eventTime,
      createdBy: ctx.actor,
    }),
  );
  await insertItems(manager, tenant, revision.id, draft.items, ctx);
  return revision;
}
async function insertItems(
  manager: EntityManager,
  tenant: string,
  revisionId: string,
  items: Labels[],
  ctx: WriteContext,
) {
  const repo = getVerifiedRepository(manager, TemplateItemEntity);
  for (const [sortOrder, label] of items.entries()) {
    await repo.save(
      repo.create({
        tenantId: tenant,
        revisionId,
        sortOrder,
        labelTr: label.tr,
        labelEn: label.en,
        labelEs: label.es,
        createdAt: ctx.eventTime,
        createdBy: ctx.actor,
      }),
    );
  }
}

export async function createRevision(
  manager: EntityManager,
  tenant: string,
  location: string,
  templateId: string,
  templateVersion: string,
  draft: Draft,
) {
  const ctx = await authorizeTemplateWrite(manager, tenant, location);
  const repo = getVerifiedRepository(manager, ChecklistTemplateEntity);
  const template = await getVerifiedRepository(manager, ChecklistTemplateEntity)
    .createQueryBuilder("t")
    .setLock("pessimistic_write")
    .where(
      "t.tenant_id = :tenant AND t.id = :templateId AND t.deleted_at IS NULL",
      { tenant, templateId },
    )
    .getOne();
  if (!template) throw new TemplateFailure("not_found");
  requireVersion(templateVersion, template.version);
  const latest = await getVerifiedRepository(
    manager,
    TemplateRevisionEntity,
  ).findOne({
    where: { tenantId: tenant, templateId },
    order: { revisionNo: "DESC" },
  });
  if ((latest?.revisionNo ?? 0) >= 2147483647)
    throw new TemplateFailure("conflict", "Revision limit reached");
  template.version = (BigInt(template.version) + 1n).toString();
  template.updatedAt = ctx.eventTime;
  template.updatedBy = ctx.actor;
  await repo.save(template);
  return insertRevision(
    manager,
    tenant,
    templateId,
    (latest?.revisionNo ?? 0) + 1,
    draft,
    ctx,
  );
}

async function lockedDraft(
  manager: EntityManager,
  tenant: string,
  id: string,
  version: string,
) {
  const revision = await getVerifiedRepository(manager, TemplateRevisionEntity)
    .createQueryBuilder("r")
    .setLock("pessimistic_write")
    .where("r.tenant_id = :tenant AND r.id = :id AND r.deleted_at IS NULL", {
      tenant,
      id,
    })
    .getOne();
  if (!revision) throw new TemplateFailure("not_found");
  requireVersion(version, revision.version);
  if (revision.status !== "draft")
    throw new TemplateFailure("conflict", "Published revision is locked");
  return revision;
}

export async function editRevision(
  manager: EntityManager,
  tenant: string,
  location: string,
  id: string,
  version: string,
  draft: Draft,
) {
  const ctx = await authorizeTemplateWrite(manager, tenant, location);
  const revision = await lockedDraft(manager, tenant, id, version);
  const itemRepo = getVerifiedRepository(manager, TemplateItemEntity);
  const items = await itemRepo.findBy({
    tenantId: tenant,
    revisionId: id,
    deletedAt: IsNull(),
  });
  for (const item of items) {
    item.deletedAt = ctx.eventTime;
    item.deletedBy = ctx.actor;
    item.updatedAt = ctx.eventTime;
    item.updatedBy = ctx.actor;
    item.version = (BigInt(item.version) + 1n).toString();
    await itemRepo.save(item);
  }
  await insertItems(manager, tenant, id, draft.items, ctx);
  revision.titleTr = draft.title.tr;
  revision.titleEn = draft.title.en;
  revision.titleEs = draft.title.es;
  revision.suggestAtKm = draft.suggestAtKm;
  revision.version = (BigInt(revision.version) + 1n).toString();
  revision.updatedAt = ctx.eventTime;
  revision.updatedBy = ctx.actor;
  return getVerifiedRepository(manager, TemplateRevisionEntity).save(revision);
}

export async function transitionRevision(
  manager: EntityManager,
  tenant: string,
  location: string,
  id: string,
  version: string,
  action: "publish" | "delete",
) {
  const ctx = await authorizeTemplateWrite(manager, tenant, location);
  const revision = await lockedDraft(manager, tenant, id, version);
  if (action === "publish") {
    const count = await getVerifiedRepository(
      manager,
      TemplateItemEntity,
    ).countBy({ tenantId: tenant, revisionId: id, deletedAt: IsNull() });
    if (!count)
      throw new TemplateFailure(
        "conflict",
        "A published revision requires an item",
      );
    revision.status = "published";
  } else {
    revision.deletedAt = ctx.eventTime;
    revision.deletedBy = ctx.actor;
  }
  revision.version = (BigInt(revision.version) + 1n).toString();
  revision.updatedAt = ctx.eventTime;
  revision.updatedBy = ctx.actor;
  return getVerifiedRepository(manager, TemplateRevisionEntity).save(revision);
}
