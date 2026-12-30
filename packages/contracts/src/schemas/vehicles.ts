import { z } from 'zod';
import { entityStatusSchema, versionSchema } from './front-desk-common.js';

const text = (max: number) => z.string().trim().min(1).max(max);

export const VehicleViewSchema = z
  .object({
    id: z.uuid(),
    plate: z.string(),
    vin: z.string().nullable(),
    make: z.string().nullable(),
    model: z.string().nullable(),
    year: z.number().int().nullable(),
    status: entityStatusSchema,
    currentCustomer: z.object({ id: z.uuid(), displayName: z.string() }).nullable(),
    /** True when the VIN is missing or not 17 characters; the vehicle is still accepted. */
    vinWarning: z.boolean(),
    version: versionSchema,
  })
  .meta({ id: 'VehicleView' });
export type VehicleView = z.infer<typeof VehicleViewSchema>;

export const CreateVehicleRequestSchema = z
  .object({
    plate: text(20),
    vin: text(40).nullable().optional(),
    make: text(60).nullable().optional(),
    model: text(60).nullable().optional(),
    year: z.number().int().min(1900).max(2100).nullable().optional(),
    customerId: z.uuid().optional(),
  })
  .meta({ id: 'CreateVehicleRequest' });
export type CreateVehicleRequest = z.infer<typeof CreateVehicleRequestSchema>;

export const UpdateVehicleRequestSchema = z
  .object({
    plate: text(20).optional(),
    vin: text(40).nullable().optional(),
    make: text(60).nullable().optional(),
    model: text(60).nullable().optional(),
    year: z.number().int().min(1900).max(2100).nullable().optional(),
    status: entityStatusSchema.optional(),
    version: versionSchema,
  })
  .meta({ id: 'UpdateVehicleRequest' });
export type UpdateVehicleRequest = z.infer<typeof UpdateVehicleRequestSchema>;

export const SetVehicleCustomerRequestSchema = z
  .object({ customerId: z.uuid(), version: versionSchema })
  .meta({ id: 'SetVehicleCustomerRequest' });
export type SetVehicleCustomerRequest = z.infer<typeof SetVehicleCustomerRequestSchema>;

export const VehicleSearchResultSchema = z
  .object({
    id: z.uuid(),
    plate: z.string(),
    make: z.string().nullable(),
    model: z.string().nullable(),
    status: entityStatusSchema,
    currentCustomer: z.object({ id: z.uuid(), displayName: z.string() }).nullable(),
  })
  .meta({ id: 'VehicleSearchResult' });
export type VehicleSearchResult = z.infer<typeof VehicleSearchResultSchema>;
