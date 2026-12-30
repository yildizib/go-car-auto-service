import { z } from 'zod';
import { utcInstantSchema } from './front-desk-common.js';

/** One technical audit row as the tenant audit view shows it. */
export const AuditEventViewSchema = z
  .object({
    id: z.uuid(),
    occurredAt: utcInstantSchema,
    action: z.string(),
    actorUserId: z.uuid().nullable(),
    actorName: z.string().nullable(),
    locationId: z.uuid().nullable(),
    subjectType: z.string().nullable(),
    subjectId: z.uuid().nullable(),
    before: z.unknown().nullable(),
    after: z.unknown().nullable(),
    reason: z.string().nullable(),
    requestId: z.uuid().nullable(),
  })
  .meta({ id: 'AuditEventView' });
export type AuditEventView = z.infer<typeof AuditEventViewSchema>;

export const AUDIT_PAGE_DEFAULT = 50;
export const AUDIT_PAGE_MAX = 200;

/** `from` is inclusive and `to` exclusive, both UTC. `action` is exact or ends with `*` for a prefix. */
export const AuditListQuerySchema = z
  .object({
    from: utcInstantSchema.optional(),
    to: utcInstantSchema.optional(),
    actorId: z.uuid().optional(),
    action: z.string().trim().min(1).max(100).optional(),
    subjectType: z.string().trim().min(1).max(60).optional(),
    subjectId: z.uuid().optional(),
    locationId: z.uuid().optional(),
    cursor: z.string().min(1).max(200).optional(),
    limit: z.coerce.number().int().min(1).max(AUDIT_PAGE_MAX).default(AUDIT_PAGE_DEFAULT),
  })
  .meta({ id: 'AuditListQuery' });
export type AuditListQuery = z.infer<typeof AuditListQuerySchema>;

export const AuditListResponseSchema = z
  .object({
    items: z.array(AuditEventViewSchema),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'AuditListResponse' });
export type AuditListResponse = z.infer<typeof AuditListResponseSchema>;
