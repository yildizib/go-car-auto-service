import { useGetVisit } from '@ge/api-client';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AmendPanel } from '../amendments/amend-panel.js';
import { Timeline } from '../history/history-card.js';
import { HandoverTab } from './handover-tab.js';
import { PartsTab } from './parts-tab.js';
import { VisitHeader } from './visit-header.js';
import { VisitTabs, type VisitTab } from './visit-tabs.js';
import { WorkSection } from './work/work-section.js';

/** Visit detail: header, then work, parts, timeline and handover tabs. */
export function VisitDetail({ visitId }: { visitId: string }) {
  const { t } = useTranslation();
  const result = useGetVisit(visitId);
  const detail = result.data;
  const [tab, setTab] = useState<VisitTab>('work');
  const [done, setDone] = useState<'closed' | 'canceled' | null>(null);
  return (
    <section className="grid gap-3" aria-label={t('frontDesk.visits.title')}>
      {result.isPending ? <p className="text-sm">{t('frontDesk.common.loading')}</p> : null}
      {detail ? (
        <>
          <VisitHeader visit={detail.visit} onHistory={() => setTab('timeline')} />
          <AmendPanel visit={detail.visit} />
          {done ? (
            <p role="status" className="rounded-md bg-ok-bg text-ok-ink p-2 text-sm font-bold">
              {t(`closure.${done}`)}
            </p>
          ) : null}
          <VisitTabs active={tab} onChange={setTab}>
            {tab === 'work' ? (
              <WorkSection visitId={visitId} visitStatus={detail.visit.status} />
            ) : null}
            {tab === 'parts' ? (
              <PartsTab visitId={visitId} visitStatus={detail.visit.status} />
            ) : null}
            {tab === 'timeline' ? (
              <Timeline entries={detail.timeline} label={t('frontDesk.visits.timeline')} />
            ) : null}
            {tab === 'handover' ? (
              <HandoverTab
                detail={detail}
                onClosed={(outcome) => {
                  setDone(outcome);
                  setTab('timeline');
                }}
              />
            ) : null}
          </VisitTabs>
        </>
      ) : null}
    </section>
  );
}
