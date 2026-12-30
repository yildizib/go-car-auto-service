import type { VisitMediaItem } from '../generated/model/index.js';
import { ApiError, geFetch } from './fetcher.js';

/**
 * Uploads one photo as multipart. The browser sets the content type with the boundary, so none is
 * given here. Failures throw `ApiError`; read the reason with `mediaErrorCode`.
 */
export function uploadVisitMedia(
  visitId: string,
  file: File,
  operationId?: string,
): Promise<VisitMediaItem> {
  const body = new FormData();
  if (operationId) body.append('operationId', operationId);
  body.append('file', file);
  return geFetch<VisitMediaItem>(`/api/v1/visits/${visitId}/media`, { method: 'POST', body });
}

/** Authenticated path of the stored bytes; fetch it with the bearer token, not as an `<img src>`. */
export const visitMediaContentUrl = (linkId: string): string => `/api/v1/media/${linkId}/content`;

export type MediaErrorCode =
  | 'file_too_large'
  | 'unsupported_media_type'
  | 'media_limit_reached'
  | 'operation_invalid'
  | 'visit_not_open'
  | 'wrong_location';

const MEDIA_ERROR_CODES: readonly string[] = [
  'file_too_large',
  'unsupported_media_type',
  'media_limit_reached',
  'operation_invalid',
  'visit_not_open',
  'wrong_location',
];

/** The media error code of a failed call, or null when it is another kind of failure. */
export function mediaErrorCode(error: unknown): MediaErrorCode | null {
  if (!(error instanceof ApiError)) return null;
  const code = (error.body as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' && MEDIA_ERROR_CODES.includes(code)
    ? (code as MediaErrorCode)
    : null;
}
