import { z } from 'zod';
import { utcInstantSchema, validRange, versionSchema } from './front-desk-common.js';
import { HistoryEntrySchema } from './history.js';

export const OpenVisitRequestSchema = z
  .object({
    customerId: z.uuid(),
    vehicleId: z.uuid(),
    appointmentId: z.uuid().optional(),
    odometerKm: z.number().int().min(0).max(5_000_000).optional(),
    odometerUnavailableReason: z.string().trim().min(1).max(200).optional(),
    dropoff: z.object({
      name: z.string().trim().min(1).max(150),
      phone: z.string().trim().min(3).max(40),
      nationalId: z.string().trim().min(1).max(30).optional(),
    }),
  })
  .refine((v) => (v.odometerKm !== undefined) !== (v.odometerUnavailableReason !== undefined), {
    message: 'Provide exactly one of odometerKm or odometerUnavailableReason',
    path: ['odometerKm'],
  })
  .meta({ id: 'OpenVisitRequest' });
export type OpenVisitRequest = z.infer<typeof OpenVisitRequestSchema>;

export const VisitViewSchema = z
  .object({
    id: z.uuid(),
    locationId: z.uuid(),
    customerId: z.uuid(),
    vehicleId: z.uuid(),
    appointmentId: z.uuid().nullable(),
    status: z.enum(['open', 'closed', 'canceled']),
    customerName: z.string(),
    plate: z.string(),
    odometerKm: z.number().int().nullable(),
    odometerUnavailableReason: z.string().nullable(),
    openedAt: utcInstantSchema,
    version: versionSchema,
  })
  .meta({ id: 'VisitView' });
export type VisitView = z.infer<typeof VisitViewSchema>;

export const HandoverViewSchema = z
  .object({
    kind: z.enum(['dropoff', 'pickup']),
    name: z.string(),
    phone: z.string().nullable(),
    /** Always masked: only the last three characters are visible. */
    nationalIdMasked: z.string().nullable(),
    staffName: z.string(),
    occurredAt: utcInstantSchema,
  })
  .meta({ id: 'HandoverView' });

export const VisitDetailViewSchema = z
  .object({
    visit: VisitViewSchema,
    handovers: z.array(HandoverViewSchema),
    timeline: z.array(HistoryEntrySchema),
  })
  .meta({ id: 'VisitDetailView' });
export type VisitDetailView = z.infer<typeof VisitDetailViewSchema>;

export const ListVisitsQuerySchema = z
  .object({
    locationId: z.uuid().optional(),
    status: z.enum(['open', 'closed', 'canceled']).optional(),
    from: utcInstantSchema,
    to: utcInstantSchema,
  })
  .refine(validRange, { message: 'Range must be positive and at most 31 days', path: ['to'] });
export type ListVisitsQuery = z.infer<typeof ListVisitsQuerySchema>;

const trimmed = (max: number) => z.string().trim().min(1).max(max);

export const CloseVisitRequestSchema = z
  .object({
    version: versionSchema,
    resultSummary: trimmed(4000),
    pickupName: trimmed(200),
    /** Required by the server when pending checklist items exist. */
    pendingItemsReason: trimmed(2000).optional(),
  })
  .meta({ id: 'CloseVisitRequest' });
export type CloseVisitRequest = z.infer<typeof CloseVisitRequestSchema>;

export const CancelVisitRequestSchema = z
  .object({ version: versionSchema, cancellationReason: trimmed(2000) })
  .meta({ id: 'CancelVisitRequest' });
export type CancelVisitRequest = z.infer<typeof CancelVisitRequestSchema>;
