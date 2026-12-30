import type { TemplateSuggestionEntry, TemplateSuggestions } from '@ge/contracts';
import { foldSearch } from '../../common/normalize.js';

const byCode = (p: TemplateSuggestionEntry, q: TemplateSuggestionEntry): number => {
  const a = foldSearch(p.templateCode);
  const b = foldSearch(q.templateCode);
  return a < b ? -1 : a > b ? 1 : 0;
};

/**
 * The suggested template is the one with the highest `suggestAtKm` not above the odometer reading
 * (ties go to the lower folded code). Everything else is listed by code. The worker still confirms.
 */
export function suggestTemplates(
  entries: readonly TemplateSuggestionEntry[],
  odometerKm: number | null,
): TemplateSuggestions {
  const sorted = [...entries].sort(byCode);
  let suggested: TemplateSuggestionEntry | null = null;
  if (odometerKm !== null) {
    for (const e of sorted) {
      if (e.suggestAtKm === null || e.suggestAtKm > odometerKm) continue;
      if (suggested === null || e.suggestAtKm > (suggested.suggestAtKm as number)) suggested = e;
    }
  }
  return { suggested, others: sorted.filter((e) => e !== suggested) };
}
