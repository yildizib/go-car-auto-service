import type { IntakeField, ScanResponse } from '../generated/model/index.js';
import { ApiError, geFetch } from './fetcher.js';

/**
 * Sends one photo to be read for a plate, VIN or odometer. Nothing is stored server-side. The
 * browser sets the multipart content type itself. Failures throw `ApiError`; read the reason with
 * `scanErrorCode`. An OCR service that is off or down is not an error: `available` is false.
 */
export function scanIntakePhoto(file: Blob, field: IntakeField): Promise<ScanResponse> {
  const body = new FormData();
  body.append('field', field);
  body.append('file', file, 'scan.jpg');
  return geFetch<ScanResponse>('/api/v1/intake/scan', { method: 'POST', body });
}

export type ScanErrorCode =
  'field_invalid' | 'file_too_large' | 'unsupported_media_type' | 'file_required';

const SCAN_ERROR_CODES: readonly string[] = [
  'field_invalid',
  'file_too_large',
  'unsupported_media_type',
  'file_required',
];

/** The scan error code of a failed call, or null when it is another kind of failure. */
export function scanErrorCode(error: unknown): ScanErrorCode | null {
  if (!(error instanceof ApiError)) return null;
  const code = (error.body as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' && SCAN_ERROR_CODES.includes(code)
    ? (code as ScanErrorCode)
    : null;
}
