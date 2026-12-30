import { z } from 'zod';
import { entityStatusSchema, versionSchema } from './front-desk-common.js';

const nameSchema = z.string().trim().min(1).max(150);

export const ContactSchema = z
  .object({
    name: nameSchema,
    phone: z.string().trim().max(40).nullable().optional(),
    email: z.email().max(200).nullable().optional(),
    isPrimary: z.boolean().default(false),
  })
  .meta({ id: 'Contact' });
export type Contact = z.infer<typeof ContactSchema>;

export const ContactViewSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    isPrimary: z.boolean(),
  })
  .meta({ id: 'ContactView' });

export const CustomerViewSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(['person', 'organization']),
    displayName: z.string(),
    status: entityStatusSchema,
    contacts: z.array(ContactViewSchema),
    version: versionSchema,
  })
  .meta({ id: 'CustomerView' });
export type CustomerView = z.infer<typeof CustomerViewSchema>;

export const CustomerSearchResultSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(['person', 'organization']),
    displayName: z.string(),
    status: entityStatusSchema,
    primaryPhone: z.string().nullable(),
    plates: z.array(z.string()),
  })
  .meta({ id: 'CustomerSearchResult' });
export type CustomerSearchResult = z.infer<typeof CustomerSearchResultSchema>;

export const CreateCustomerRequestSchema = z
  .object({
    kind: z.enum(['person', 'organization']),
    displayName: nameSchema,
    contacts: z.array(ContactSchema).max(20).default([]),
  })
  .refine((v) => v.kind === 'person' || v.contacts.some((c) => c.isPrimary), {
    message: 'An organization needs a primary contact',
    path: ['contacts'],
  })
  .refine((v) => v.contacts.filter((c) => c.isPrimary).length <= 1, {
    message: 'Only one primary contact',
    path: ['contacts'],
  })
  .meta({ id: 'CreateCustomerRequest' });
export type CreateCustomerRequest = z.infer<typeof CreateCustomerRequestSchema>;

export const UpdateCustomerRequestSchema = z
  .object({
    displayName: nameSchema.optional(),
    status: entityStatusSchema.optional(),
    contacts: z.array(ContactSchema).max(20).optional(),
    version: versionSchema,
  })
  .meta({ id: 'UpdateCustomerRequest' });
export type UpdateCustomerRequest = z.infer<typeof UpdateCustomerRequestSchema>;

export const CreateCustomerResponseSchema = z
  .object({
    customer: CustomerViewSchema,
    /** Possible duplicates found at creation time; the customer is created regardless. */
    duplicates: z.array(CustomerSearchResultSchema),
  })
  .meta({ id: 'CreateCustomerResponse' });
export type CreateCustomerResponse = z.infer<typeof CreateCustomerResponseSchema>;
