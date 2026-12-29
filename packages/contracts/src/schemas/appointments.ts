import { z } from 'zod';
import { utcInstantSchema, validRange, versionSchema } from './front-desk-common.js';

const refSchema = z.object({ id: z.uuid(), label: z.string() });

export const AppointmentViewSchema = z
  .object({
    id: z.uuid(),
    locationId: z.uuid(),
    customer: refSchema.nullable(),
    vehicle: refSchema.nullable(),
    scheduledAt: utcInstantSchema,
    status: z.enum(['scheduled', 'canceled', 'converted']),
    note: z.string().nullable(),
    cancellationReason: z.string().nullable(),
    version: versionSchema,
  })
  .meta({ id: 'AppointmentView' });
export type AppointmentView = z.infer<typeof AppointmentViewSchema>;

export const CreateAppointmentRequestSchema = z
  .object({
    scheduledAt: utcInstantSchema,
    customerId: z.uuid().optional(),
    vehicleId: z.uuid().optional(),
    note: z.string().trim().max(500).optional(),
  })
  .meta({ id: 'CreateAppointmentRequest' });
export type CreateAppointmentRequest = z.infer<typeof CreateAppointmentRequestSchema>;

export const UpdateAppointmentRequestSchema = z
  .object({
    scheduledAt: utcInstantSchema.optional(),
    customerId: z.uuid().nullable().optional(),
    vehicleId: z.uuid().nullable().optional(),
    note: z.string().trim().max(500).nullable().optional(),
    version: versionSchema,
  })
  .meta({ id: 'UpdateAppointmentRequest' });
export type UpdateAppointmentRequest = z.infer<typeof UpdateAppointmentRequestSchema>;

export const CancelAppointmentRequestSchema = z
  .object({ reason: z.string().trim().min(1).max(300), version: versionSchema })
  .meta({ id: 'CancelAppointmentRequest' });
export type CancelAppointmentRequest = z.infer<typeof CancelAppointmentRequestSchema>;

export const ListAppointmentsQuerySchema = z
  .object({ locationId: z.uuid(), from: utcInstantSchema, to: utcInstantSchema })
  .refine(validRange, { message: 'Range must be positive and at most 31 days', path: ['to'] });
export type ListAppointmentsQuery = z.infer<typeof ListAppointmentsQuerySchema>;
