import { useListOperations } from '@ge/api-client';
import { StatusBadge } from '@ge/ui';
import { useTranslation } from 'react-i18next';

/** Every part used on the visit's operations (adding and voiding stay on the operation cards). */
export function PartsTab({ visitId }: { visitId: string }) {
  const { t } = useTranslation();
  const list = useListOperations(visitId);
  const parts = (list.data?.operations ?? []).flatMap((operation) => operation.parts);
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <section className="grid content-start gap-2" aria-label={t('frontDesk.visits.partsHeading')}>
        <h3 className="text-sm font-extrabold">{t('frontDesk.visits.partsHeading')}</h3>
        {list.isPending ? <p className="text-sm">{t('work.loading')}</p> : null}
        {list.data && parts.length === 0 ? (
          <p className="text-sm">{t('frontDesk.visits.noParts')}</p>
        ) : null}
        {parts.map((part) => (
          <div key={part.id} className="rounded-lg bg-surface p-3 text-sm shadow-card">
            <div className="flex items-center justify-between gap-2">
              <strong>
                {part.partName} × {part.quantity}
              </strong>
              {part.voidedAt ? (
                <StatusBadge tone="err">{t('frontDesk.visits.voided')}</StatusBadge>
              ) : (
                <StatusBadge tone="info">{part.partCode ?? '—'}</StatusBadge>
              )}
            </div>
            <p className="text-xs text-ink-2">{part.addedBy}</p>
          </div>
        ))}
      </section>
      <section className="grid content-start gap-2" aria-label={t('frontDesk.visits.photos')}>
        <h3 className="text-sm font-extrabold">{t('frontDesk.visits.photos')}</h3>
        <p className="text-sm">{t('frontDesk.visits.noPhotos')}</p>
      </section>
    </div>
  );
}
