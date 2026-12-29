import { z } from 'zod';
import { utcInstantSchema } from './front-desk-common.js';

export const HistoryEntrySchema = z
  .object({
    id: z.uuid(),
    eventCode: z.string(),
    eventData: z.record(z.string(), z.unknown()),
    actorName: z.string(),
    occurredAt: utcInstantSchema,
    locationId: z.uuid().nullable(),
    visitId: z.uuid().nullable(),
    subjectType: z.string(),
    subjectId: z.uuid(),
  })
  .meta({ id: 'HistoryEntry' });
export type HistoryEntry = z.infer<typeof HistoryEntrySchema>;
