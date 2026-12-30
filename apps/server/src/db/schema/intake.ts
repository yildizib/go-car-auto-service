import { sql } from 'drizzle-orm';
import { check, foreignKey, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { serviceVisit } from './front-desk.js';
import { tenant, tenantMembership } from './identity.js';
import { mediaAsset } from './media.js';

/**
 * What reception confirmed for plate, VIN or odometer at intake, next to what the OCR service
 * proposed. Insert-only: a later correction is a record amendment, not an edit of this row.
 */
export const intakeCapture = pgTable(
  'intake_capture',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenant.id),
    visitId: uuid('visit_id').notNull(),
    assetId: uuid('asset_id'),
    fieldName: text('field_name').notNull(),
    ocrCandidate: text('ocr_candidate'),
    confirmedValue: text('confirmed_value').notNull(),
    decision: text('decision').notNull(),
    confirmedByMembershipId: uuid('confirmed_by_membership_id').notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique('intake_capture_visit_field_uq').on(t.visitId, t.fieldName),
    foreignKey({
      columns: [t.tenantId, t.visitId],
      foreignColumns: [serviceVisit.tenantId, serviceVisit.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.assetId],
      foreignColumns: [mediaAsset.tenantId, mediaAsset.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.confirmedByMembershipId],
      foreignColumns: [tenantMembership.tenantId, tenantMembership.id],
    }),
    check('intake_capture_field_ck', sql`${t.fieldName} in ('plate','vin','odometer')`),
    check('intake_capture_decision_ck', sql`${t.decision} in ('manual','confirmed','corrected')`),
    check('intake_capture_value_ck', sql`btrim(${t.confirmedValue}) <> ''`),
    check(
      'intake_capture_candidate_ck',
      sql`(${t.decision} = 'manual' and ${t.ocrCandidate} is null)
        or (${t.decision} = 'confirmed' and ${t.ocrCandidate} is not null and ${t.ocrCandidate} = ${t.confirmedValue})
        or (${t.decision} = 'corrected' and ${t.ocrCandidate} is not null and ${t.ocrCandidate} <> ${t.confirmedValue})`,
    ),
  ],
);
