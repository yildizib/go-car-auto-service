import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, isNotNull, sql } from 'drizzle-orm';
import type {
  ArchiveRequest,
  CreateTemplateRequest,
  DraftContent,
  PublishedTemplate,
  PublishRequest,
  TemplateListEntry,
  TemplateRevisionView,
  TemplateView,
  UpdateDraftRequest,
} from '@ge/contracts';
import type { Actor } from '../../auth/staff/current-actor.js';
import { foldSearch } from '../../common/normalize.js';
import { checklistTemplate, templateItem, templateRevision } from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';
import { HistoryWriter } from '../../front-desk/history/history.writer.js';
import {
  conflict,
  isUniqueViolation,
  notFound,
  versionConflict,
} from '../../tenant-admin/common.js';

type TemplateRow = typeof checklistTemplate.$inferSelect;
type RevisionRow = typeof templateRevision.$inferSelect;
type ItemRow = typeof templateItem.$inferSelect;

const bump = () => ({ version: sql`${templateRevision.version} + 1`, updatedAt: sql`now()` });

/** Checklist templates: tenant-wide, revisioned, and frozen once a revision is published. */
@Injectable()
export class TemplatesService {
  constructor(private readonly history: HistoryWriter) {}

  async list(tx: Tx, status: 'active' | 'archived'): Promise<TemplateListEntry[]> {
    const templates = await tx
      .select()
      .from(checklistTemplate)
      .where(eq(checklistTemplate.status, status))
      .orderBy(asc(checklistTemplate.normalizedCode), asc(checklistTemplate.id));
    if (templates.length === 0) return [];
    const revisions = await tx
      .select()
      .from(templateRevision)
      .where(
        inArray(
          templateRevision.templateId,
          templates.map((t) => t.id),
        ),
      );
    return templates.map((t) => {
      const own = revisions.filter((r) => r.templateId === t.id);
      const latest = latestPublished(own);
      return {
        id: t.id,
        code: t.code,
        status: t.status,
        version: t.version,
        latestPublished: latest
          ? {
              revisionId: latest.id,
              revisionNo: latest.revisionNo,
              titleTr: latest.titleTr,
              titleEn: latest.titleEn,
              titleEs: latest.titleEs,
              suggestAtKm: latest.suggestAtKm,
            }
          : null,
        hasDraft: own.some((r) => r.publishedAt === null),
      };
    });
  }

  async create(tx: Tx, actor: Actor, dto: CreateTemplateRequest): Promise<TemplateView> {
    const normalizedCode = foldSearch(dto.code);
    const [taken] = await tx
      .select({ id: checklistTemplate.id })
      .from(checklistTemplate)
      .where(
        and(
          eq(checklistTemplate.tenantId, actor.tenantId),
          eq(checklistTemplate.normalizedCode, normalizedCode),
        ),
      );
    if (taken) throw conflict('template_code_taken');
    let created: TemplateRow;
    try {
      [created] = (await tx
        .insert(checklistTemplate)
        .values({ tenantId: actor.tenantId, code: dto.code, normalizedCode })
        .returning()) as [TemplateRow];
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict('template_code_taken');
      throw error;
    }
    const [revision] = await tx
      .insert(templateRevision)
      .values({
        tenantId: actor.tenantId,
        templateId: created.id,
        revisionNo: 1,
        ...columns(dto.content),
      })
      .returning();
    await this.writeItems(tx, actor.tenantId, revision!.id, dto.content);
    return this.get(tx, created.id);
  }

  async get(tx: Tx, id: string): Promise<TemplateView> {
    const [row] = await tx.select().from(checklistTemplate).where(eq(checklistTemplate.id, id));
    if (!row) throw notFound();
    return this.view(tx, row);
  }

  async updateDraft(
    tx: Tx,
    _actor: Actor,
    id: string,
    revisionId: string,
    dto: UpdateDraftRequest,
  ): Promise<TemplateRevisionView> {
    const current = await this.revision(tx, id, revisionId);
    if (current.publishedAt) throw conflict('revision_not_draft');
    const [updated] = await tx
      .update(templateRevision)
      .set({ ...columns(dto.content), ...bump() })
      .where(
        and(
          eq(templateRevision.id, revisionId),
          eq(templateRevision.version, dto.version),
          isNull(templateRevision.publishedAt),
        ),
      )
      .returning();
    if (!updated) throw await this.lostRevisionUpdate(tx, id, revisionId);
    await tx.delete(templateItem).where(eq(templateItem.revisionId, revisionId));
    await this.writeItems(tx, updated.tenantId, revisionId, dto.content);
    return this.revisionView(tx, updated);
  }

  async newDraft(tx: Tx, actor: Actor, id: string): Promise<TemplateRevisionView> {
    const [template] = await tx
      .select()
      .from(checklistTemplate)
      .where(eq(checklistTemplate.id, id))
      .for('update');
    if (!template) throw notFound();
    if (template.status === 'archived') throw conflict('template_archived');
    const revisions = await tx
      .select()
      .from(templateRevision)
      .where(eq(templateRevision.templateId, id));
    if (revisions.some((r) => r.publishedAt === null)) throw conflict('draft_exists');
    const base = latestPublished(revisions);
    if (!base) throw conflict('draft_exists');
    const nextNo = Math.max(...revisions.map((r) => r.revisionNo)) + 1;
    let draft: RevisionRow;
    try {
      [draft] = (await tx
        .insert(templateRevision)
        .values({
          tenantId: actor.tenantId,
          templateId: id,
          revisionNo: nextNo,
          titleTr: base.titleTr,
          titleEn: base.titleEn,
          titleEs: base.titleEs,
          suggestAtKm: base.suggestAtKm,
        })
        .returning()) as [RevisionRow];
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict('draft_exists');
      throw error;
    }
    const items = await this.items(tx, base.id);
    if (items.length > 0) {
      await tx.insert(templateItem).values(
        items.map((i) => ({
          tenantId: actor.tenantId,
          revisionId: draft.id,
          sortOrder: i.sortOrder,
          labelTr: i.labelTr,
          labelEn: i.labelEn,
          labelEs: i.labelEs,
        })),
      );
    }
    return this.revisionView(tx, draft);
  }

  async publish(
    tx: Tx,
    actor: Actor,
    id: string,
    revisionId: string,
    dto: PublishRequest,
  ): Promise<TemplateRevisionView> {
    const current = await this.revision(tx, id, revisionId);
    if (current.publishedAt) throw conflict('revision_not_draft');
    const items = await this.items(tx, revisionId);
    const titles = [current.titleTr, current.titleEn, current.titleEs];
    const labels = items.flatMap((i) => [i.labelTr, i.labelEn, i.labelEs]);
    if ([...titles, ...labels].some((v) => v.trim() === '') || items.length === 0) {
      throw conflict('revision_incomplete');
    }
    const [published] = await tx
      .update(templateRevision)
      .set({
        publishedAt: sql`now()`,
        publishedByMembershipId: actor.membershipId,
        ...bump(),
      })
      .where(
        and(
          eq(templateRevision.id, revisionId),
          eq(templateRevision.version, dto.version),
          isNull(templateRevision.publishedAt),
        ),
      )
      .returning();
    if (!published) throw await this.lostRevisionUpdate(tx, id, revisionId);
    const [template] = await tx
      .select()
      .from(checklistTemplate)
      .where(eq(checklistTemplate.id, id));
    await this.history.record(tx, actor, {
      subjectType: 'template',
      subjectId: id,
      eventCode: 'template.revision.published',
      eventData: { code: template!.code, revisionNo: published.revisionNo },
    });
    return this.revisionView(tx, published);
  }

  async discard(tx: Tx, _actor: Actor, id: string, revisionId: string): Promise<void> {
    const [locked] = await tx
      .select()
      .from(templateRevision)
      .where(and(eq(templateRevision.id, revisionId), eq(templateRevision.templateId, id)))
      .for('update');
    if (!locked) throw notFound();
    if (locked.publishedAt) throw conflict('revision_not_draft');
    await tx.delete(templateItem).where(eq(templateItem.revisionId, revisionId));
    await tx.delete(templateRevision).where(eq(templateRevision.id, revisionId));
    const remaining = await tx
      .select({ id: templateRevision.id })
      .from(templateRevision)
      .where(eq(templateRevision.templateId, id))
      .limit(1);
    if (remaining.length === 0) {
      await tx.delete(checklistTemplate).where(eq(checklistTemplate.id, id));
    }
  }

  archive(tx: Tx, actor: Actor, id: string, dto: ArchiveRequest): Promise<TemplateView> {
    return this.setStatus(tx, actor, id, dto, 'archived');
  }

  restore(tx: Tx, actor: Actor, id: string, dto: ArchiveRequest): Promise<TemplateView> {
    return this.setStatus(tx, actor, id, dto, 'active');
  }

  async listPublished(tx: Tx): Promise<PublishedTemplate[]> {
    const templates = await tx
      .select()
      .from(checklistTemplate)
      .where(eq(checklistTemplate.status, 'active'));
    if (templates.length === 0) return [];
    const revisions = await tx
      .select()
      .from(templateRevision)
      .where(
        and(
          inArray(
            templateRevision.templateId,
            templates.map((t) => t.id),
          ),
          isNotNull(templateRevision.publishedAt),
        ),
      );
    const latest = templates.flatMap((t) => {
      const rev = latestPublished(revisions.filter((r) => r.templateId === t.id));
      return rev ? [{ template: t, rev }] : [];
    });
    if (latest.length === 0) return [];
    const counts = await tx
      .select({ revisionId: templateItem.revisionId, n: sql<number>`count(*)::int` })
      .from(templateItem)
      .where(
        inArray(
          templateItem.revisionId,
          latest.map((l) => l.rev.id),
        ),
      )
      .groupBy(templateItem.revisionId);
    return latest
      .sort((p, q) =>
        p.template.normalizedCode < q.template.normalizedCode
          ? -1
          : p.template.normalizedCode > q.template.normalizedCode
            ? 1
            : 0,
      )
      .map(({ template, rev }) => ({
        templateId: template.id,
        code: template.code,
        revisionId: rev.id,
        revisionNo: rev.revisionNo,
        titleTr: rev.titleTr,
        titleEn: rev.titleEn,
        titleEs: rev.titleEs,
        suggestAtKm: rev.suggestAtKm,
        itemCount: counts.find((c) => c.revisionId === rev.id)?.n ?? 0,
      }));
  }

  private async setStatus(
    tx: Tx,
    actor: Actor,
    id: string,
    dto: ArchiveRequest,
    to: 'active' | 'archived',
  ): Promise<TemplateView> {
    const from = to === 'archived' ? 'active' : 'archived';
    const [updated] = await tx
      .update(checklistTemplate)
      .set({ status: to, version: sql`${checklistTemplate.version} + 1`, updatedAt: sql`now()` })
      .where(
        and(
          eq(checklistTemplate.id, id),
          eq(checklistTemplate.version, dto.version),
          eq(checklistTemplate.status, from),
        ),
      )
      .returning();
    if (!updated) {
      const [row] = await tx.select().from(checklistTemplate).where(eq(checklistTemplate.id, id));
      if (!row) throw notFound();
      if (row.status === to) return this.view(tx, row);
      throw versionConflict();
    }
    await this.history.record(tx, actor, {
      subjectType: 'template',
      subjectId: id,
      eventCode: to === 'archived' ? 'template.archived' : 'template.restored',
      eventData: { code: updated.code },
    });
    return this.view(tx, updated);
  }

  private async revision(tx: Tx, templateId: string, revisionId: string): Promise<RevisionRow> {
    const [row] = await tx
      .select()
      .from(templateRevision)
      .where(and(eq(templateRevision.id, revisionId), eq(templateRevision.templateId, templateId)));
    if (!row) throw notFound();
    return row;
  }

  /** A conditional update matched nothing: say whether the revision froze or the version moved. */
  private async lostRevisionUpdate(tx: Tx, templateId: string, revisionId: string): Promise<Error> {
    const row = await this.revision(tx, templateId, revisionId);
    return row.publishedAt ? conflict('revision_not_draft') : versionConflict();
  }

  private async items(tx: Tx, revisionId: string): Promise<ItemRow[]> {
    return tx
      .select()
      .from(templateItem)
      .where(eq(templateItem.revisionId, revisionId))
      .orderBy(asc(templateItem.sortOrder));
  }

  private async writeItems(
    tx: Tx,
    tenantId: string,
    revisionId: string,
    content: DraftContent,
  ): Promise<void> {
    if (content.items.length === 0) return;
    await tx.insert(templateItem).values(
      content.items.map((item, index) => ({
        tenantId,
        revisionId,
        sortOrder: index + 1,
        labelTr: item.labelTr,
        labelEn: item.labelEn,
        labelEs: item.labelEs,
      })),
    );
  }

  private async revisionView(tx: Tx, row: RevisionRow): Promise<TemplateRevisionView> {
    return toRevisionView(row, await this.items(tx, row.id));
  }

  private async view(tx: Tx, row: TemplateRow): Promise<TemplateView> {
    const revisions = await tx
      .select()
      .from(templateRevision)
      .where(eq(templateRevision.templateId, row.id))
      .orderBy(desc(templateRevision.revisionNo));
    const items = revisions.length
      ? await tx
          .select()
          .from(templateItem)
          .where(
            inArray(
              templateItem.revisionId,
              revisions.map((r) => r.id),
            ),
          )
          .orderBy(asc(templateItem.sortOrder))
      : [];
    return {
      id: row.id,
      code: row.code,
      status: row.status,
      version: row.version,
      revisions: revisions.map((r) =>
        toRevisionView(
          r,
          items.filter((i) => i.revisionId === r.id),
        ),
      ),
    };
  }
}

function columns(content: DraftContent) {
  return {
    titleTr: content.titleTr,
    titleEn: content.titleEn,
    titleEs: content.titleEs,
    suggestAtKm: content.suggestAtKm,
  };
}

function latestPublished(revisions: RevisionRow[]): RevisionRow | undefined {
  return revisions
    .filter((r) => r.publishedAt !== null)
    .sort((p, q) => q.revisionNo - p.revisionNo)[0];
}

function toRevisionView(row: RevisionRow, items: ItemRow[]): TemplateRevisionView {
  return {
    id: row.id,
    revisionNo: row.revisionNo,
    titleTr: row.titleTr,
    titleEn: row.titleEn,
    titleEs: row.titleEs,
    suggestAtKm: row.suggestAtKm,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    version: row.version,
    items: items.map((i) => ({
      id: i.id,
      sortOrder: i.sortOrder,
      labelTr: i.labelTr,
      labelEn: i.labelEn,
      labelEs: i.labelEs,
    })),
  };
}
