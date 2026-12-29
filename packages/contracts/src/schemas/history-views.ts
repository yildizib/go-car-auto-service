import { z } from 'zod';
import { AppointmentViewSchema } from './appointments.js';
import { utcInstantSchema } from './front-desk-common.js';
import { HistoryEntrySchema } from './history.js';
import { VisitViewSchema } from './visits.js';

const refSchema = z.object({ id: z.uuid(), label: z.string() });

export const OwnershipSchema = z
  .object({
    customer: refSchema,
    validFrom: utcInstantSchema,
    validTo: utcInstantSchema.nullable(),
  })
  .meta({ id: 'VehicleOwnership' });

/** Customer or vehicle history, newest first; `associations` is present on vehicle history only. */
export const HistoryViewSchema = z
  .object({
    visits: z.array(VisitViewSchema),
    appointments: z.array(AppointmentViewSchema),
    associations: z.array(OwnershipSchema).optional(),
    timeline: z.array(HistoryEntrySchema),
  })
  .meta({ id: 'HistoryView' });
export type HistoryView = z.infer<typeof HistoryViewSchema>;
