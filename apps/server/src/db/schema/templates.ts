import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenant, tenantMembership } from './identity.js';

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => timestamptz('created_at').notNull().defaultNow();
const updatedAt = () => timestamptz('updated_at').notNull().defaultNow();
const version = () => bigint('version', { mode: 'number' }).notNull().default(1);
const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenant.id);

export const templateStatus = pgEnum('template_status', ['active', 'archived']);

// Tenant-scoped: forced RLS, audit triggers and the published-revision freeze triggers
// live in 0006_templates_rls_audit.sql.

export const checklistTemplate = pgTable(
  'checklist_template',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    /** As typed by the admin; immutable after creation. */
    code: text('code').notNull(),
    /** foldSearch(code), the uniqueness key within a tenant. */
    normalizedCode: text('normalized_code').notNull(),
    status: templateStatus('status').notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    unique('checklist_template_tenant_id_uq').on(t.tenantId, t.id),
    uniqueIndex('checklist_template_code_uq').on(t.tenantId, t.normalizedCode),
  ],
);

export const templateRevision = pgTable(
  'template_revision',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    templateId: uuid('template_id').notNull(),
    revisionNo: integer('revision_no').notNull(),
    titleTr: text('title_tr').notNull().default(''),
    titleEn: text('title_en').notNull().default(''),
    titleEs: text('title_es').notNull().default(''),
    suggestAtKm: integer('suggest_at_km'),
    /** Null while the revision is a draft; once set the revision is frozen. */
    publishedAt: timestamptz('published_at'),
    publishedByMembershipId: uuid('published_by_membership_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    unique('template_revision_tenant_id_uq').on(t.tenantId, t.id),
    unique('template_revision_no_uq').on(t.templateId, t.revisionNo),
    foreignKey({
      columns: [t.tenantId, t.templateId],
      foreignColumns: [checklistTemplate.tenantId, checklistTemplate.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.publishedByMembershipId],
      foreignColumns: [tenantMembership.tenantId, tenantMembership.id],
    }),
    uniqueIndex('template_revision_one_draft_uq')
      .on(t.templateId)
      .where(sql`${t.publishedAt} is null`),
    check('template_revision_km_ck', sql`${t.suggestAtKm} is null or ${t.suggestAtKm} > 0`),
  ],
);

export const templateItem = pgTable(
  'template_item',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    revisionId: uuid('revision_id').notNull(),
    sortOrder: integer('sort_order').notNull(),
    labelTr: text('label_tr').notNull().default(''),
    labelEn: text('label_en').notNull().default(''),
    labelEs: text('label_es').notNull().default(''),
  },
  (t) => [
    unique('template_item_tenant_id_uq').on(t.tenantId, t.id),
    unique('template_item_order_uq').on(t.revisionId, t.sortOrder),
    foreignKey({
      columns: [t.tenantId, t.revisionId],
      foreignColumns: [templateRevision.tenantId, templateRevision.id],
    }),
  ],
);
