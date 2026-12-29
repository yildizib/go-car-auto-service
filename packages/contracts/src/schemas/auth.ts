import { z } from 'zod';
import { permissionKeySchema } from '../permissions/catalog.js';

export const MIN_PASSWORD_LENGTH = 10;

export const LoginRequestSchema = z
  .object({
    loginName: z.string().trim().min(1).max(100),
    password: z.string().min(1).max(200),
  })
  .meta({ id: 'LoginRequest' });
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const PasswordChangeRequestSchema = z
  .object({
    currentPassword: z.string().min(1).max(200),
    newPassword: z.string().min(MIN_PASSWORD_LENGTH).max(200),
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ['newPassword'],
    message: 'The new password must differ from the current one',
  })
  .meta({ id: 'PasswordChangeRequest' });
export type PasswordChangeRequest = z.infer<typeof PasswordChangeRequestSchema>;

export const SelectTenantRequestSchema = z
  .object({ tenantId: z.uuid() })
  .meta({ id: 'SelectTenantRequest' });
export type SelectTenantRequest = z.infer<typeof SelectTenantRequestSchema>;

export const SelectLocationRequestSchema = z
  .object({ locationId: z.uuid() })
  .meta({ id: 'SelectLocationRequest' });
export type SelectLocationRequest = z.infer<typeof SelectLocationRequestSchema>;

const LocationRefSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  timeZone: z.string(),
});

export const SessionViewSchema = z
  .object({
    user: z.object({ id: z.uuid(), loginName: z.string() }),
    passwordChangeRequired: z.boolean(),
    memberships: z.array(
      z.object({
        membershipId: z.uuid(),
        tenantId: z.uuid(),
        tenantName: z.string(),
        displayName: z.string(),
      }),
    ),
    tenantId: z.uuid().nullable(),
    activeLocation: LocationRefSchema.nullable(),
    /** Empty before a tenant is selected. */
    locations: z.array(LocationRefSchema),
    /** Empty before a tenant is selected. */
    permissions: z.array(permissionKeySchema),
  })
  .meta({ id: 'SessionView' });
export type SessionView = z.infer<typeof SessionViewSchema>;

export const AuthResponseSchema = z
  .object({ accessToken: z.string(), session: SessionViewSchema })
  .meta({ id: 'AuthResponse' });
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const ErrorResponseSchema = z
  .object({ code: z.string(), message: z.string().optional() })
  .meta({ id: 'ErrorResponse' });
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;
