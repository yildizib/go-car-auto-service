import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type {
  AddPartRequest,
  CreateOperationRequest,
  OperationList,
  OperationView,
  TemplateSuggestions,
  UpdateChecklistItemRequest,
  UpdateOperationRequest,
  VoidRequest,
} from '@ge/contracts';
import type { Actor } from '../../auth/staff/current-actor.js';
import {
  checklistTemplate,
  operationChecklistItem,
  operationPart,
  serviceOperation,
  serviceVisit,
  templateItem,
  templateRevision,
  tenantMembership,
} from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';
import { HistoryWriter } from '../../front-desk/history/history.writer.js';
import { conflict, notFound, versionConflict } from '../../tenant-admin/common.js';
import { TemplatesService } from '../templates/templates.service.js';
import { suggestTemplates } from './suggestions.js';

type VisitRow = typeof serviceVisit.$inferSelect;
type OperationRow = typeof serviceOperation.$inferSelect;
type ItemRow = typeof operationChecklistItem.$inferSelect;
type PartRow = typeof operationPart.$inferSelect;

/** Operations, checklist items and parts of an open visit. The visit row lock serialises writers. */
@Injectable()
export class OperationsService {
  constructor(
    private readonly history: HistoryWriter,
    private readonly templates: TemplatesService,
  ) {}

  async list(tx: Tx, visitId: string): Promise<OperationList> {
    await this.loadVisit(tx, visitId);
    const rows = await tx
      .select()
      .from(serviceOperation)
      .where(eq(serviceOperation.visitId, visitId))
      .orderBy(asc(serviceOperation.createdAt), asc(serviceOperation.id));
    return { operations: await this.toViews(tx, rows) };
  }

  async suggestions(tx: Tx, visitId: string): Promise<TemplateSuggestions> {
    const visit = await this.loadVisit(tx, visitId);
    const published = await this.templates.listPublished(tx);
    return suggestTemplates(
      published.map((p) => ({
        templateCode: p.code,
        revisionId: p.revisionId,
        revisionNo: p.revisionNo,
        titles: { tr: p.titleTr, en: p.titleEn, es: p.titleEs },
        suggestAtKm: p.suggestAtKm,
        itemCount: p.itemCount,
      })),
      visit.odometerKm,
    );
  }

  async create(
    tx: Tx,
    actor: Actor,
    visitId: string,
    body: CreateOperationRequest,
  ): Promise<OperationView> {
    const visit = await this.loadOpenVisit(tx, actor, visitId);
    let operation: OperationRow | undefined;
    if (body.kind === 'free') {
      [operation] = await tx
        .insert(serviceOperation)
        .values({
          tenantId: actor.tenantId,
          visitId,
          kind: 'free',
          title: body.title,
          note: body.note,
          createdByMembershipId: actor.membershipId,
        })
        .returning();
    } else {
      const [revision] = await tx
        .select({ revision: templateRevision, status: checklistTemplate.status })
        .from(templateRevision)
        .innerJoin(checklistTemplate, eq(checklistTemplate.id, templateRevision.templateId))
        .where(eq(templateRevision.id, body.templateRevisionId));
      if (!revision || revision.revision.publishedAt === null || revision.status !== 'active') {
        throw conflict('template_unavailable');
      }
      [operation] = await tx
        .insert(serviceOperation)
        .values({
          tenantId: actor.tenantId,
          visitId,
          kind: 'maintenance',
          templateRevisionId: revision.revision.id,
          titleTr: revision.revision.titleTr,
          titleEn: revision.revision.titleEn,
          titleEs: revision.revision.titleEs,
          note: body.note ?? null,
          createdByMembershipId: actor.membershipId,
        })
        .returning();
      const items = await tx
        .select()
        .from(templateItem)
        .where(eq(templateItem.revisionId, revision.revision.id))
        .orderBy(asc(templateItem.sortOrder));
      if (items.length > 0) {
        await tx.insert(operationChecklistItem).values(
          items.map((i) => ({
            tenantId: actor.tenantId,
            operationId: operation!.id,
            templateItemId: i.id,
            sortOrder: i.sortOrder,
            labelTr: i.labelTr,
            labelEn: i.labelEn,
            labelEs: i.labelEs,
            updatedByMembershipId: actor.membershipId,
          })),
        );
      }
    }
    const created = operation!;
    await this.record(tx, actor, visit, 'operation.created', {
      operationId: created.id,
      kind: created.kind,
      templateRevisionId: created.templateRevisionId,
    });
    return this.view(tx, visitId, created.id);
  }

  async update(
    tx: Tx,
    actor: Actor,
    visitId: string,
    operationId: string,
    body: UpdateOperationRequest,
  ): Promise<OperationView> {
    await this.loadOpenVisit(tx, actor, visitId);
    const operation = await this.loadOperation(tx, visitId, operationId);
    if (operation.voidedAt) throw conflict('operation_voided');
    if (operation.kind === 'maintenance' && body.title !== undefined) {
      throw new BadRequestException({ code: 'invalid_kind_fields' });
    }
    const changed = await tx
      .update(serviceOperation)
      .set({
        ...(body.title === undefined ? {} : { title: body.title }),
        ...(body.note === undefined ? {} : { note: body.note }),
        version: sql`${serviceOperation.version} + 1`,
        updatedAt: sql`now()`,
      })
      .where(and(eq(serviceOperation.id, operationId), eq(serviceOperation.version, body.version)))
      .returning({ id: serviceOperation.id });
    if (changed.length === 0) throw versionConflict();
    return this.view(tx, visitId, operationId);
  }

  async void(
    tx: Tx,
    actor: Actor,
    visitId: string,
    operationId: string,
    body: VoidRequest,
  ): Promise<OperationView> {
    const visit = await this.loadOpenVisit(tx, actor, visitId);
    const operation = await this.loadOperation(tx, visitId, operationId);
    if (operation.voidedAt) throw conflict('operation_voided');
    const changed = await tx
      .update(serviceOperation)
      .set({
        voidedAt: sql`now()`,
        voidedByMembershipId: actor.membershipId,
        version: sql`${serviceOperation.version} + 1`,
        updatedAt: sql`now()`,
      })
      .where(and(eq(serviceOperation.id, operationId), eq(serviceOperation.version, body.version)))
      .returning({ id: serviceOperation.id });
    if (changed.length === 0) throw versionConflict();
    await this.record(tx, actor, visit, 'operation.voided', { operationId });
    return this.view(tx, visitId, operationId);
  }

  async updateItem(
    tx: Tx,
    actor: Actor,
    visitId: string,
    operationId: string,
    itemId: string,
    body: UpdateChecklistItemRequest,
  ): Promise<OperationView> {
    const visit = await this.loadOpenVisit(tx, actor, visitId);
    const operation = await this.loadOperation(tx, visitId, operationId);
    const [item] = await tx
      .select({ id: operationChecklistItem.id })
      .from(operationChecklistItem)
      .where(
        and(
          eq(operationChecklistItem.id, itemId),
          eq(operationChecklistItem.operationId, operationId),
        ),
      );
    if (!item) throw notFound();
    if (operation.voidedAt) throw conflict('operation_voided');
    const changed = await tx
      .update(operationChecklistItem)
      .set({
        status: body.status,
        notApplicableReason: body.status === 'not_applicable' ? (body.reason ?? null) : null,
        updatedByMembershipId: actor.membershipId,
        updatedAt: sql`now()`,
        version: sql`${operationChecklistItem.version} + 1`,
      })
      .where(
        and(
          eq(operationChecklistItem.id, itemId),
          eq(operationChecklistItem.version, body.version),
        ),
      )
      .returning({ id: operationChecklistItem.id });
    if (changed.length === 0) throw versionConflict();
    await this.record(tx, actor, visit, 'checklist.item.updated', {
      operationId,
      itemId,
      status: body.status,
      ...(body.reason === undefined ? {} : { reason: body.reason }),
    });
    return this.view(tx, visitId, operationId);
  }

  async addPart(
    tx: Tx,
    actor: Actor,
    visitId: string,
    operationId: string,
    body: AddPartRequest,
  ): Promise<OperationView> {
    const visit = await this.loadOpenVisit(tx, actor, visitId);
    const operation = await this.loadOperation(tx, visitId, operationId);
    if (operation.voidedAt) throw conflict('operation_voided');
    const [part] = await tx
      .insert(operationPart)
      .values({
        tenantId: actor.tenantId,
        operationId,
        partName: body.partName,
        partCode: body.partCode ?? null,
        quantity: body.quantity,
        addedByMembershipId: actor.membershipId,
      })
      .returning({ id: operationPart.id });
    await this.record(tx, actor, visit, 'part.added', {
      operationId,
      partId: part!.id,
      partName: body.partName,
      quantity: body.quantity,
    });
    return this.view(tx, visitId, operationId);
  }

  async voidPart(
    tx: Tx,
    actor: Actor,
    visitId: string,
    operationId: string,
    partId: string,
    body: VoidRequest,
  ): Promise<OperationView> {
    const visit = await this.loadOpenVisit(tx, actor, visitId);
    const operation = await this.loadOperation(tx, visitId, operationId);
    const [part] = await tx
      .select({ id: operationPart.id })
      .from(operationPart)
      .where(and(eq(operationPart.id, partId), eq(operationPart.operationId, operationId)));
    if (!part) throw notFound();
    if (operation.voidedAt) throw conflict('operation_voided');
    // An already voided part has a bumped version, so a stale void also lands here.
    const changed = await tx
      .update(operationPart)
      .set({
        voidedAt: sql`now()`,
        voidedByMembershipId: actor.membershipId,
        version: sql`${operationPart.version} + 1`,
      })
      .where(
        and(
          eq(operationPart.id, partId),
          eq(operationPart.version, body.version),
          sql`${operationPart.voidedAt} is null`,
        ),
      )
      .returning({ id: operationPart.id });
    if (changed.length === 0) throw versionConflict();
    await this.record(tx, actor, visit, 'part.voided', { operationId, partId });
    return this.view(tx, visitId, operationId);
  }

  private async loadVisit(tx: Tx, visitId: string, lock = false): Promise<VisitRow> {
    const query = tx.select().from(serviceVisit).where(eq(serviceVisit.id, visitId));
    const [visit] = await (lock ? query.for('update') : query);
    if (!visit) throw notFound();
    return visit;
  }

  /** Locks the visit, then checks location and status so a closing visit cannot race a write. */
  private async loadOpenVisit(tx: Tx, actor: Actor, visitId: string): Promise<VisitRow> {
    const visit = await this.loadVisit(tx, visitId, true);
    if (actor.activeLocationId !== visit.locationId) {
      throw new ForbiddenException({ code: 'wrong_location' });
    }
    if (visit.status !== 'open') throw conflict('visit_not_open');
    return visit;
  }

  private async loadOperation(tx: Tx, visitId: string, operationId: string): Promise<OperationRow> {
    const [operation] = await tx
      .select()
      .from(serviceOperation)
      .where(and(eq(serviceOperation.id, operationId), eq(serviceOperation.visitId, visitId)));
    if (!operation) throw notFound();
    return operation;
  }

  private record(
    tx: Tx,
    actor: Actor,
    visit: VisitRow,
    eventCode: string,
    eventData: Record<string, unknown>,
  ): Promise<void> {
    return this.history.record(tx, actor, {
      subjectType: 'visit',
      subjectId: visit.id,
      visitId: visit.id,
      eventCode,
      eventData,
      locationId: visit.locationId,
    });
  }

  private async view(tx: Tx, visitId: string, operationId: string): Promise<OperationView> {
    const operation = await this.loadOperation(tx, visitId, operationId);
    const [view] = await this.toViews(tx, [operation]);
    return view!;
  }

  private async toViews(tx: Tx, operations: OperationRow[]): Promise<OperationView[]> {
    if (operations.length === 0) return [];
    const ids = operations.map((o) => o.id);
    const items = await tx
      .select()
      .from(operationChecklistItem)
      .where(inArray(operationChecklistItem.operationId, ids))
      .orderBy(asc(operationChecklistItem.sortOrder));
    const parts = await tx
      .select()
      .from(operationPart)
      .where(inArray(operationPart.operationId, ids))
      .orderBy(asc(operationPart.createdAt), asc(operationPart.id));
    const memberIds = [
      ...new Set([
        ...operations.map((o) => o.createdByMembershipId),
        ...items.map((i) => i.updatedByMembershipId),
        ...parts.map((p) => p.addedByMembershipId),
      ]),
    ];
    const members = await tx
      .select({ id: tenantMembership.id, name: tenantMembership.displayName })
      .from(tenantMembership)
      .where(inArray(tenantMembership.id, memberIds));
    const name = (id: string) => members.find((m) => m.id === id)?.name ?? '';
    return operations.map((o) => ({
      id: o.id,
      visitId: o.visitId,
      kind: o.kind,
      templateRevisionId: o.templateRevisionId,
      title: o.title,
      titles:
        o.kind === 'maintenance'
          ? { tr: o.titleTr ?? '', en: o.titleEn ?? '', es: o.titleEs ?? '' }
          : null,
      note: o.note,
      createdBy: name(o.createdByMembershipId),
      createdAt: o.createdAt.toISOString(),
      voidedAt: o.voidedAt?.toISOString() ?? null,
      version: o.version,
      items: items.filter((i) => i.operationId === o.id).map((i) => itemView(i, name)),
      parts: parts.filter((p) => p.operationId === o.id).map((p) => partView(p, name)),
    }));
  }
}

const itemView = (i: ItemRow, name: (id: string) => string) => ({
  id: i.id,
  sortOrder: i.sortOrder,
  labels: { tr: i.labelTr, en: i.labelEn, es: i.labelEs },
  status: i.status,
  reason: i.notApplicableReason,
  updatedBy: name(i.updatedByMembershipId),
  updatedAt: i.updatedAt.toISOString(),
  version: i.version,
});

const partView = (p: PartRow, name: (id: string) => string) => ({
  id: p.id,
  partName: p.partName,
  partCode: p.partCode,
  quantity: p.quantity,
  addedBy: name(p.addedByMembershipId),
  createdAt: p.createdAt.toISOString(),
  voidedAt: p.voidedAt?.toISOString() ?? null,
  version: p.version,
});
