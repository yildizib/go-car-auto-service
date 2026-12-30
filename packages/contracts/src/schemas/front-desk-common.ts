import { z } from 'zod';

export const entityStatusSchema = z.enum(['active', 'inactive']);
export const versionSchema = z.number().int().min(1);
/** A UTC instant: ISO 8601 with an explicit `Z`. */
export const utcInstantSchema = z.iso.datetime({ offset: false });
/** Why a delivered record is being corrected: 1 to 500 characters. */
export const amendmentReasonSchema = z.string().trim().min(1).max(500);

export const FRONT_DESK_ERROR_CODES = [
  'vin_taken',
  'vehicle_locked',
  'vehicle_not_delivered',
  'visit_not_closed',
  'no_change',
  'bad_cursor',
  'customer_not_current',
  'customer_inactive',
  'vehicle_inactive',
  'appointment_already_converted',
  'appointment_not_scheduled',
  'has_open_visit',
  'wrong_location',
  'version_conflict',
] as const;
export type FrontDeskErrorCode = (typeof FRONT_DESK_ERROR_CODES)[number];

export const MAX_RANGE_MS = 31 * 24 * 60 * 60 * 1000;

/** Half-open UTC range `[from, to)`, at most 31 days. */
export function validRange(v: { from: string; to: string }): boolean {
  const span = Date.parse(v.to) - Date.parse(v.from);
  return span > 0 && span <= MAX_RANGE_MS;
}

/** `?q=` for the customer and vehicle searches; blank returns the most recent records. */
export const SearchQuerySchema = z.object({ q: z.string().trim().max(100).optional() });
export type SearchQuery = z.infer<typeof SearchQuerySchema>;
