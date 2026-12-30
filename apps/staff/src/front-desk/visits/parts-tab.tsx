import { useListOperations } from '@ge/api-client';
import { StatusBadge } from '@ge/ui';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/use-session.js';
import { PhotosCard } from './photos/photos-card.js';

/** Every part used on the visit's operations (adding and voiding stay on the operation cards). */
export function PartsTab({
  visitId,
  visitStatus,
}: {
  visitId: string;
  visitStatus: 'open' | 'closed' | 'canceled';
}) {
  const { t } = useTranslation();
  const { session } = useSession();
  const can = (permission: string) => session?.permissions.some((p) => p === permission) ?? false;
  const list = useListOperations(visitId);
  const parts = (list.data?.operations ?? []).flatMap((operation) => operation.parts);
  return (
    <div className="grid gap-3 min-[1080px]:grid-cols-2">
      <section
        className="grid content-start gap-2 rounded-xl bg-surface p-4 shadow-card"
        aria-label={t('frontDesk.visits.partsHeading')}
      >
        <h3 className="text-sm font-extrabold">{t('frontDesk.visits.partsHeading')}</h3>
        {list.isPending ? <p className="text-sm">{t('work.loading')}</p> : null}
        {list.data && parts.length === 0 ? (
          <p className="text-sm">{t('frontDesk.visits.noParts')}</p>
        ) : null}
        {parts.map((part) => (
          <div key={part.id} className="rounded-lg border border-line p-3 text-sm">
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
      <PhotosCard
        visitId={visitId}
        editable={visitStatus === 'open'}
        canAdd={can('media.add')}
        canVoid={can('media.void_open')}
      />
    </div>
  );
}
