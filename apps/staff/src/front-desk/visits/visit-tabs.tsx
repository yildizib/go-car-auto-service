import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export const VISIT_TABS = ['work', 'parts', 'timeline', 'handover'] as const;
export type VisitTab = (typeof VISIT_TABS)[number];

/** Tab strip plus the active panel (ARIA tablist/tab/tabpanel). */
export function VisitTabs({
  active,
  onChange,
  children,
}: {
  active: VisitTab;
  onChange: (tab: VisitTab) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-3">
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-line">
        {VISIT_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            id={`visit-tab-${tab}`}
            aria-selected={active === tab}
            aria-controls="visit-tabpanel"
            onClick={() => onChange(tab)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-bold ${
              active === tab ? 'border-brand text-brand' : 'border-transparent text-ink-2'
            }`}
          >
            {t(`frontDesk.visits.tabs.${tab}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="visit-tabpanel" aria-labelledby={`visit-tab-${active}`}>
        {children}
      </div>
    </div>
  );
}
