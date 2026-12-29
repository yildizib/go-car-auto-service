import { z } from 'zod';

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
