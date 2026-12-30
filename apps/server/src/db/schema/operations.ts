import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { serviceVisit } from './front-desk.js';
import { tenant, tenantMembership } from './identity.js';
import { templateItem, templateRevision } from './templates.js';

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => timestamptz('created_at').notNull().defaultNow();
const version = () => bigint('version', { mode: 'number' }).notNull().default(1);
const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenant.id);

export const operationKind = pgEnum('operation_kind', ['maintenance', 'free']);
export const checklistItemStatus = pgEnum('checklist_item_status', [
  'pending',
  'done',
  'not_applicable',
]);

// Tenant-scoped: forced RLS, audit triggers and the visit lock trigger live in
// 0008_operations_rls_audit.sql.

export const serviceOperation = pgTable(
  'service_operation',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    visitId: uuid('visit_id').notNull(),
    kind: operationKind('kind').notNull(),
    templateRevisionId: uuid('template_revision_id'),
    /** Free operations only. Maintenance copies the three revision titles instead. */
    title: text('title'),
    titleTr: text('title_tr'),
    titleEn: text('title_en'),
    titleEs: text('title_es'),
    note: text('note'),
    createdByMembershipId: uuid('created_by_membership_id').notNull(),
    createdAt: createdAt(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
    voidedAt: timestamptz('voided_at'),
    voidedByMembershipId: uuid('voided_by_membership_id'),
    version: version(),
  },
  (t) => [
    unique('service_operation_tenant_id_uq').on(t.tenantId, t.id),
    unique('service_operation_tenant_visit_id_uq').on(t.tenantId, t.visitId, t.id),
    foreignKey({
      columns: [t.tenantId, t.visitId],
      foreignColumns: [serviceVisit.tenantId, serviceVisit.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.templateRevisionId],
      foreignColumns: [templateRevision.tenantId, templateRevision.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.createdByMembershipId],
      foreignColumns: [tenantMembership.tenantId, tenantMembership.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.voidedByMembershipId],
      foreignColumns: [tenantMembership.tenantId, tenantMembership.id],
    }),
    check(
      'service_operation_kind_ck',
      sql`(${t.kind} = 'maintenance' and ${t.templateRevisionId} is not null and ${t.title} is null
          and ${t.titleTr} is not null and ${t.titleEn} is not null and ${t.titleEs} is not null)
        or (${t.kind} = 'free' and ${t.templateRevisionId} is null and ${t.title} is not null
          and length(btrim(${t.title})) > 0 and ${t.note} is not null and length(btrim(${t.note})) > 0
          and ${t.titleTr} is null and ${t.titleEn} is null and ${t.titleEs} is null)`,
    ),
    index('service_operation_visit_idx').on(t.tenantId, t.visitId, t.createdAt),
  ],
);

export const operationChecklistItem = pgTable(
  'operation_checklist_item',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    operationId: uuid('operation_id').notNull(),
    /** Provenance only; labels below are copies, so later template edits never reach history. */
    templateItemId: uuid('template_item_id'),
    sortOrder: integer('sort_order').notNull(),
    labelTr: text('label_tr').notNull(),
    labelEn: text('label_en').notNull(),
    labelEs: text('label_es').notNull(),
    status: checklistItemStatus('status').notNull().default('pending'),
    notApplicableReason: text('not_applicable_reason'),
    updatedByMembershipId: uuid('updated_by_membership_id').notNull(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
    version: version(),
  },
  (t) => [
    unique('operation_checklist_item_tenant_id_uq').on(t.tenantId, t.id),
    unique('operation_checklist_item_order_uq').on(t.operationId, t.sortOrder),
    foreignKey({
      columns: [t.tenantId, t.operationId],
      foreignColumns: [serviceOperation.tenantId, serviceOperation.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.templateItemId],
      foreignColumns: [templateItem.tenantId, templateItem.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.updatedByMembershipId],
      foreignColumns: [tenantMembership.tenantId, tenantMembership.id],
    }),
    check(
      'operation_checklist_item_reason_ck',
      sql`(${t.status} = 'not_applicable') = (${t.notApplicableReason} is not null and length(btrim(${t.notApplicableReason})) > 0)
        and (${t.status} = 'not_applicable' or ${t.notApplicableReason} is null)`,
    ),
  ],
);

export const operationPart = pgTable(
  'operation_part',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    operationId: uuid('operation_id').notNull(),
    partName: text('part_name').notNull(),
    partCode: text('part_code'),
    quantity: numeric('quantity', { precision: 10, scale: 2, mode: 'number' }).notNull(),
    addedByMembershipId: uuid('added_by_membership_id').notNull(),
    createdAt: createdAt(),
    voidedAt: timestamptz('voided_at'),
    voidedByMembershipId: uuid('voided_by_membership_id'),
    version: version(),
  },
  (t) => [
    unique('operation_part_tenant_id_uq').on(t.tenantId, t.id),
    foreignKey({
      columns: [t.tenantId, t.operationId],
      foreignColumns: [serviceOperation.tenantId, serviceOperation.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.addedByMembershipId],
      foreignColumns: [tenantMembership.tenantId, tenantMembership.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.voidedByMembershipId],
      foreignColumns: [tenantMembership.tenantId, tenantMembership.id],
    }),
    check('operation_part_quantity_ck', sql`${t.quantity} > 0`),
    check('operation_part_name_ck', sql`length(btrim(${t.partName})) > 0`),
    index('operation_part_operation_idx').on(t.tenantId, t.operationId),
  ],
);
