import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { serviceVisit } from './front-desk.js';
import { tenant, tenantMembership } from './identity.js';
import { serviceOperation } from './operations.js';

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => timestamptz('created_at').notNull().defaultNow();
const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenant.id);

/** Stored file metadata. Rows are insert-only; the bytes live behind the storage port. */
export const mediaAsset = pgTable(
  'media_asset',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    storageKey: text('storage_key').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    sha256: text('sha256').notNull(),
    status: text('status').notNull().default('stored'),
    uploadedByMembershipId: uuid('uploaded_by_membership_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('media_asset_tenant_id_uq').on(t.tenantId, t.id),
    unique('media_asset_key_uq').on(t.tenantId, t.storageKey),
    foreignKey({
      columns: [t.tenantId, t.uploadedByMembershipId],
      foreignColumns: [tenantMembership.tenantId, tenantMembership.id],
    }),
    check(
      'media_asset_mime_ck',
      sql`${t.mimeType} in ('image/jpeg','image/png','image/webp','image/heic','image/heif')`,
    ),
    check('media_asset_size_ck', sql`${t.sizeBytes} > 0`),
    check('media_asset_sha_ck', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check('media_asset_status_ck', sql`${t.status} = 'stored'`),
  ],
);

/** A photo linked to a visit (intake) or to one of its operations. Voided, never deleted. */
export const visitMedia = pgTable(
  'visit_media',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    visitId: uuid('visit_id').notNull(),
    operationId: uuid('operation_id'),
    assetId: uuid('asset_id').notNull(),
    purpose: text('purpose').notNull(),
    linkedByMembershipId: uuid('linked_by_membership_id').notNull(),
    createdAt: createdAt(),
    voidedAt: timestamptz('voided_at'),
    voidedByMembershipId: uuid('voided_by_membership_id'),
    voidReason: text('void_reason'),
  },
  (t) => [
    unique('visit_media_tenant_id_uq').on(t.tenantId, t.id),
    foreignKey({
      columns: [t.tenantId, t.visitId],
      foreignColumns: [serviceVisit.tenantId, serviceVisit.id],
    }),
    foreignKey({
      name: 'visit_media_operation_visit_fk',
      columns: [t.tenantId, t.visitId, t.operationId],
      foreignColumns: [serviceOperation.tenantId, serviceOperation.visitId, serviceOperation.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.assetId],
      foreignColumns: [mediaAsset.tenantId, mediaAsset.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.linkedByMembershipId],
      foreignColumns: [tenantMembership.tenantId, tenantMembership.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.voidedByMembershipId],
      foreignColumns: [tenantMembership.tenantId, tenantMembership.id],
    }),
    check(
      'visit_media_purpose_ck',
      sql`(${t.purpose} = 'intake' and ${t.operationId} is null) or (${t.purpose} = 'operation' and ${t.operationId} is not null)`,
    ),
    check(
      'visit_media_void_ck',
      sql`(${t.voidedAt} is null and ${t.voidedByMembershipId} is null and ${t.voidReason} is null) or (${t.voidedAt} is not null and ${t.voidedByMembershipId} is not null and length(btrim(${t.voidReason})) > 0)`,
    ),
    index('visit_media_visit_idx').on(t.tenantId, t.visitId),
  ],
);
