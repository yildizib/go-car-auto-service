import { useGetVisit } from '@ge/api-client';
import { useTranslation } from 'react-i18next';

/** Visit detail; Task 12 extends this with handovers, timeline and history cards. */
export function VisitDetail({ visitId }: { visitId: string }) {
  const { t } = useTranslation();
  const visit = useGetVisit(visitId);
  return (
    <section className="grid gap-3" aria-label={t('frontDesk.visits.title')}>
      <h2 className="text-xl font-extrabold">{t('frontDesk.visits.title')}</h2>
      {visit.isPending ? <p className="text-sm">{t('frontDesk.common.loading')}</p> : null}
      {visit.data ? (
        <p className="text-sm">
          {visit.data.visit.plate} · {visit.data.visit.customerName}
        </p>
      ) : null}
    </section>
  );
}
