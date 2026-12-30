import { z } from 'zod';

export const MEDIA_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
] as const;
export type MediaMimeType = (typeof MEDIA_ALLOWED_MIME_TYPES)[number];

export const MEDIA_MAX_PER_VISIT = 50;
export const MEDIA_MAX_REASON_LENGTH = 500;

export const MEDIA_ERROR_CODES = [
  'file_too_large',
  'unsupported_media_type',
  'media_limit_reached',
  'operation_invalid',
  'visit_not_open',
  'wrong_location',
] as const;
export type MediaErrorCode = (typeof MEDIA_ERROR_CODES)[number];

export const VisitMediaItemSchema = z
  .object({
    id: z.uuid(),
    visitId: z.uuid(),
    operationId: z.uuid().nullable(),
    purpose: z.enum(['intake', 'operation']),
    mimeType: z.enum(MEDIA_ALLOWED_MIME_TYPES),
    sizeBytes: z.number().int().positive(),
    addedBy: z.string(),
    createdAt: z.string(),
    voidedAt: z.string().nullable(),
  })
  .meta({ id: 'VisitMediaItem' });
export type VisitMediaItem = z.infer<typeof VisitMediaItemSchema>;

export const VisitMediaListSchema = z
  .object({ media: z.array(VisitMediaItemSchema) })
  .meta({ id: 'VisitMediaList' });
export type VisitMediaList = z.infer<typeof VisitMediaListSchema>;

export const VoidMediaRequestSchema = z
  .object({ reason: z.string().trim().min(1).max(MEDIA_MAX_REASON_LENGTH) })
  .meta({ id: 'VoidMediaRequest' });
export type VoidMediaRequest = z.infer<typeof VoidMediaRequestSchema>;
