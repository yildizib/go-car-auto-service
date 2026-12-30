import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { appUser, location, supportSession, tenant } from './identity.js';

/**
 * Append-only technical audit record. tenant_id is NULL for platform and pre-tenant events,
 * which only ge_platform can read. The app roles may INSERT and SELECT, never UPDATE/DELETE.
 */
export const auditEvent = pgTable(
  'audit_event',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').references(() => tenant.id),
    locationId: uuid('location_id').references(() => location.id),
    actorUserId: uuid('actor_user_id').references(() => appUser.id),
    supportSessionId: uuid('support_session_id').references(() => supportSession.id),
    action: text('action').notNull(),
    subjectType: text('subject_type'),
    subjectId: uuid('subject_id'),
    beforeData: jsonb('before_data'),
    afterData: jsonb('after_data'),
    reason: text('reason'),
    requestId: uuid('request_id'),
    occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index('audit_event_tenant_occurred_idx').on(t.tenantId, t.occurredAt, t.action),
    index('audit_event_subject_idx').on(t.tenantId, t.subjectType, t.subjectId, t.occurredAt),
  ],
);
