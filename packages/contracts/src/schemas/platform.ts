import { z } from 'zod';
import { timeZoneSchema } from './tenant-admin.js';

export const PlatformLoginRequestSchema = z
  .object({
    loginName: z.string().trim().min(1).max(100),
    password: z.string().min(1).max(200),
  })
  .meta({ id: 'PlatformLoginRequest' });
export type PlatformLoginRequest = z.infer<typeof PlatformLoginRequestSchema>;

/** The password step proves nothing on its own; only the TOTP step yields a session. */
export const PlatformChallengeResponseSchema = z
  .object({ challengeToken: z.string() })
  .meta({ id: 'PlatformChallengeResponse' });
export type PlatformChallengeResponse = z.infer<typeof PlatformChallengeResponseSchema>;

export const PlatformTotpRequestSchema = z
  .object({
    challengeToken: z.string().min(1).max(2000),
    code: z.string().regex(/^\d{6}$/),
  })
  .meta({ id: 'PlatformTotpRequest' });
export type PlatformTotpRequest = z.infer<typeof PlatformTotpRequestSchema>;

export const PlatformAdminViewSchema = z
  .object({ id: z.uuid(), loginName: z.string() })
  .meta({ id: 'PlatformAdminView' });
export type PlatformAdminView = z.infer<typeof PlatformAdminViewSchema>;

export const PlatformSessionResponseSchema = z
  .object({ accessToken: z.string(), admin: PlatformAdminViewSchema })
  .meta({ id: 'PlatformSessionResponse' });
export type PlatformSessionResponse = z.infer<typeof PlatformSessionResponseSchema>;

const localeSchema = z.enum(['tr', 'en', 'es']);

export const TenantSummarySchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    status: z.enum(['active', 'inactive', 'suspended']),
    defaultLocale: localeSchema,
    /** Active locations only. */
    locationCount: z.number().int().min(0),
    /** Active memberships of active logins. */
    activeUserCount: z.number().int().min(0),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'TenantSummary' });
export type TenantSummary = z.infer<typeof TenantSummarySchema>;

export const ProvisionTenantRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    defaultLocale: localeSchema,
    location: z.object({
      name: z.string().trim().min(1).max(100),
      timeZone: timeZoneSchema,
    }),
    admin: z.object({
      loginName: z.string().trim().min(1).max(100),
      displayName: z.string().trim().min(1).max(100),
    }),
  })
  .meta({ id: 'ProvisionTenantRequest' });
export type ProvisionTenantRequest = z.infer<typeof ProvisionTenantRequestSchema>;

export const ProvisionTenantResponseSchema = z
  .object({
    tenant: TenantSummarySchema,
    adminLoginName: z.string(),
    /** Shown once; only its hash is stored. */
    temporaryPassword: z.string(),
  })
  .meta({ id: 'ProvisionTenantResponse' });
export type ProvisionTenantResponse = z.infer<typeof ProvisionTenantResponseSchema>;
