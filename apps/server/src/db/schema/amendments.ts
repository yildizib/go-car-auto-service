import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { serviceVisit, vehicle } from './front-desk.js';
import { appUser, tenant } from './identity.js';

/**
 * Insert-only correction record for a delivered vehicle or a closed visit. It keeps the reason and
 * the before/after values; the ordinary lock still refuses every other write to those records.
 */
export const recordAmendment = pgTable(
  'record_amendment',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenant.id),
    visitId: uuid('visit_id'),
    vehicleId: uuid('vehicle_id'),
    beforeData: jsonb('before_data').notNull(),
    afterData: jsonb('after_data').notNull(),
    reason: text('reason').notNull(),
    actorUserId: uuid('actor_user_id')
      .notNull()
      .references(() => appUser.id),
    occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.tenantId, t.visitId],
      foreignColumns: [serviceVisit.tenantId, serviceVisit.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.vehicleId],
      foreignColumns: [vehicle.tenantId, vehicle.id],
    }),
    check(
      'record_amendment_subject_ck',
      sql`(${t.visitId} is not null and ${t.vehicleId} is null) or (${t.visitId} is null and ${t.vehicleId} is not null)`,
    ),
    check('record_amendment_reason_ck', sql`btrim(${t.reason}) <> ''`),
    index('record_amendment_visit_idx').on(t.tenantId, t.visitId),
    index('record_amendment_vehicle_idx').on(t.tenantId, t.vehicleId),
  ],
);
