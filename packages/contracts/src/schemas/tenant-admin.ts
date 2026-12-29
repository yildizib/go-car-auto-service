import { z } from 'zod';
import { permissionKeySchema } from '../permissions/catalog.js';

const timeZones = new Set(Intl.supportedValuesOf('timeZone'));
// `Intl.supportedValuesOf` omits the UTC aliases, which are valid IANA zones.
timeZones.add('UTC');

export const timeZoneSchema = z
  .string()
  .refine((zone) => timeZones.has(zone), { message: 'Unknown IANA time zone' });

const entityStatusSchema = z.enum(['active', 'inactive']);
const versionSchema = z.number().int().min(1);
const idList = z.array(z.uuid()).max(200);
const nameSchema = z.string().trim().min(1).max(100);

// ---- Users ---------------------------------------------------------------------------

export const UserViewSchema = z
  .object({
    membershipId: z.uuid(),
    userId: z.uuid(),
    loginName: z.string(),
    displayName: z.string(),
    status: entityStatusSchema,
    roleIds: z.array(z.uuid()),
    locationIds: z.array(z.uuid()),
    mustChangePassword: z.boolean(),
    version: versionSchema,
  })
  .meta({ id: 'UserView' });
export type UserView = z.infer<typeof UserViewSchema>;

export const CreateUserRequestSchema = z
  .object({
    loginName: z.string().trim().min(1).max(100),
    displayName: nameSchema,
    roleIds: idList,
    locationIds: idList,
  })
  .meta({ id: 'CreateUserRequest' });
export type CreateUserRequest = z.infer<typeof CreateUserRequestSchema>;

export const CreateUserResponseSchema = z
  .object({
    user: UserViewSchema,
    /** Shown once. Null when an existing login was attached to this tenant. */
    temporaryPassword: z.string().nullable(),
  })
  .meta({ id: 'CreateUserResponse' });
export type CreateUserResponse = z.infer<typeof CreateUserResponseSchema>;

export const UpdateUserRequestSchema = z
  .object({
    displayName: nameSchema.optional(),
    roleIds: idList.optional(),
    locationIds: idList.optional(),
    status: entityStatusSchema.optional(),
    version: versionSchema,
  })
  .meta({ id: 'UpdateUserRequest' });
export type UpdateUserRequest = z.infer<typeof UpdateUserRequestSchema>;

export const ResetPasswordResponseSchema = z
  .object({ temporaryPassword: z.string() })
  .meta({ id: 'ResetPasswordResponse' });
export type ResetPasswordResponse = z.infer<typeof ResetPasswordResponseSchema>;

// ---- Roles ---------------------------------------------------------------------------

export const RoleViewSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    protectedAdmin: z.boolean(),
    status: entityStatusSchema,
    permissions: z.array(permissionKeySchema),
    version: versionSchema,
  })
  .meta({ id: 'RoleView' });
export type RoleView = z.infer<typeof RoleViewSchema>;

export const CreateRoleRequestSchema = z
  .object({ name: nameSchema, permissions: z.array(permissionKeySchema).max(100) })
  .meta({ id: 'CreateRoleRequest' });
export type CreateRoleRequest = z.infer<typeof CreateRoleRequestSchema>;

export const UpdateRoleRequestSchema = z
  .object({
    name: nameSchema.optional(),
    permissions: z.array(permissionKeySchema).max(100).optional(),
    status: entityStatusSchema.optional(),
    version: versionSchema,
  })
  .meta({ id: 'UpdateRoleRequest' });
export type UpdateRoleRequest = z.infer<typeof UpdateRoleRequestSchema>;

export const PermissionCatalogSchema = z
  .object({ permissions: z.array(permissionKeySchema) })
  .meta({ id: 'PermissionCatalog' });

// ---- Locations -----------------------------------------------------------------------

export const LocationViewSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    timeZone: z.string(),
    status: entityStatusSchema,
    version: versionSchema,
  })
  .meta({ id: 'LocationView' });
export type LocationView = z.infer<typeof LocationViewSchema>;

export const CreateLocationRequestSchema = z
  .object({ name: nameSchema, timeZone: timeZoneSchema })
  .meta({ id: 'CreateLocationRequest' });
export type CreateLocationRequest = z.infer<typeof CreateLocationRequestSchema>;

export const UpdateLocationRequestSchema = z
  .object({
    name: nameSchema.optional(),
    timeZone: timeZoneSchema.optional(),
    status: entityStatusSchema.optional(),
    version: versionSchema,
  })
  .meta({ id: 'UpdateLocationRequest' });
export type UpdateLocationRequest = z.infer<typeof UpdateLocationRequestSchema>;
