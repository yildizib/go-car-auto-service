import { z } from 'zod';
import {
  amendmentReasonSchema,
  utcInstantSchema,
  validRange,
  versionSchema,
} from './front-desk-common.js';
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

const AMENDABLE_VISIT_FIELDS = [
  'resultSummary',
  'odometerKm',
  'odometerUnavailableReason',
  'pendingItemsReason',
] as const;

/**
 * Corrects a closed visit. Needs a reason and at least one field. Giving `odometerKm` replaces an
 * unavailable reason and vice versa; giving both is invalid. A null `pendingItemsReason` clears it.
 */
export const AmendVisitRequestSchema = z
  .object({
    version: versionSchema,
    reason: amendmentReasonSchema,
    resultSummary: trimmed(4000).optional(),
    odometerKm: z.number().int().min(0).max(5_000_000).optional(),
    odometerUnavailableReason: trimmed(500).optional(),
    pendingItemsReason: trimmed(2000).nullable().optional(),
  })
  .refine((v) => AMENDABLE_VISIT_FIELDS.some((k) => v[k] !== undefined), {
    message: 'at least one visit field is required',
  })
  .refine((v) => v.odometerKm === undefined || v.odometerUnavailableReason === undefined, {
    message: 'give either the odometer reading or why it is unavailable',
    path: ['odometerKm'],
  })
  .meta({ id: 'AmendVisitRequest' });
export type AmendVisitRequest = z.infer<typeof AmendVisitRequestSchema>;

/** Timeline data of `visit.amended`. `before` and `after` hold only the changed fields. */
export const VisitAmendedDataSchema = z.object({
  fields: z.array(z.enum(AMENDABLE_VISIT_FIELDS)).min(1),
  before: z.record(z.string(), z.unknown()),
  after: z.record(z.string(), z.unknown()),
  reason: z.string(),
});
export type VisitAmendedData = z.infer<typeof VisitAmendedDataSchema>;

export const CancelVisitRequestSchema = z
  .object({ version: versionSchema, cancellationReason: trimmed(2000) })
  .meta({ id: 'CancelVisitRequest' });
export type CancelVisitRequest = z.infer<typeof CancelVisitRequestSchema>;
