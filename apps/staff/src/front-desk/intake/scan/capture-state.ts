import type { CaptureDecision, CreateCapturesRequest, IntakeField } from '@ge/api-client';

/** A photo kept in browser memory and what OCR proposed for it (null when it read nothing). */
export type Held = { file: Blob; candidate: string | null };

/** What the wizard collected for one field: its held scan, if any, and the final value. */
export type Taken = Partial<Record<IntakeField, { held: Held | undefined; value: string }>>;

/** How the final value relates to the OCR proposal; null when the field was left empty. */
export function decide(held: Held | undefined, value: string): CaptureDecision | null {
  const final = value.trim();
  if (final === '') return null;
  if (!held || held.candidate === null) return 'manual';
  return held.candidate === final ? 'confirmed' : 'corrected';
}

const ORDER: readonly IntakeField[] = ['plate', 'vin', 'odometer'];

/** The capture request for fields that were scanned; null when there is nothing to record. */
export function toRequest(
  taken: Taken,
  links: Partial<Record<IntakeField, string>>,
): CreateCapturesRequest | null {
  const captures: CreateCapturesRequest['captures'] = [];
  for (const field of ORDER) {
    const entry = taken[field];
    if (!entry?.held) continue;
    const decision = decide(entry.held, entry.value);
    if (!decision) continue;
    captures.push({
      field,
      decision,
      ocrCandidate: entry.held.candidate,
      confirmedValue: entry.value.trim(),
      mediaLinkId: links[field] ?? null,
    });
  }
  return captures.length > 0 ? { captures } : null;
}
