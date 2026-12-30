import { z } from 'zod';

export const StartSupportSessionRequestSchema = z
  .object({
    tenantId: z.uuid(),
    reason: z.string().trim().min(10).max(500),
    durationMinutes: z.number().int().min(5).max(240).default(60),
  })
  .meta({ id: 'StartSupportSessionRequest' });
export type StartSupportSessionRequest = z.infer<typeof StartSupportSessionRequestSchema>;

export const SUPPORT_SESSION_STATES = ['active', 'ended', 'expired'] as const;

export const SupportSessionSchema = z
  .object({
    id: z.uuid(),
    tenantId: z.uuid(),
    tenantName: z.string(),
    reason: z.string(),
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    endedAt: z.iso.datetime().nullable(),
    /** Computed on the database clock when the session is read. */
    state: z.enum(SUPPORT_SESSION_STATES),
  })
  .meta({ id: 'SupportSession' });
export type SupportSession = z.infer<typeof SupportSessionSchema>;
