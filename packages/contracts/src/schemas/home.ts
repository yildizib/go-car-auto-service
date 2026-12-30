import { z } from 'zod';
import { AppointmentViewSchema } from './appointments.js';
import { utcInstantSchema } from './front-desk-common.js';

const LIST_CAP = 5;
const count = z.number().int().min(0);

export const HomeVisitSchema = z
  .object({
    id: z.uuid(),
    locationId: z.uuid(),
    customerName: z.string(),
    plate: z.string(),
    odometerKm: z.number().int().nullable(),
    openedAt: utcInstantSchema,
  })
  .meta({ id: 'HomeVisit' });
export type HomeVisit = z.infer<typeof HomeVisitSchema>;

/** Every section is optional: the server includes one only when the caller holds its key. */
export const HomeSummarySchema = z
  .object({
    openVisitsHere: z.object({ count, items: z.array(HomeVisitSchema).max(LIST_CAP) }).optional(),
    openVisitsTenant: z.object({ count }).optional(),
    scheduledAppointments: z
      .object({ count, items: z.array(AppointmentViewSchema).max(LIST_CAP) })
      .optional(),
    registry: z.object({ vehicles: count.optional(), customers: count.optional() }).optional(),
  })
  .meta({ id: 'HomeSummary' });
export type HomeSummary = z.infer<typeof HomeSummarySchema>;

export const HOME_LIST_CAP = LIST_CAP;
