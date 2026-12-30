import { useListOperations } from '@ge/api-client';
import { useTranslation } from 'react-i18next';

export interface ClosureCounts {
  operations: number;
  parts: number;
  pending: number;
}

/** Counts live operations, live parts and pending checklist items of the visit. */
export function useClosureCounts(visitId: string): ClosureCounts {
  const list = useListOperations(visitId);
  const live = (list.data?.operations ?? []).filter((o) => !o.voidedAt);
  return {
    operations: live.length,
    parts: live.flatMap((o) => o.parts).filter((p) => !p.voidedAt).length,
    pending: live.flatMap((o) => o.items).filter((i) => i.status === 'pending').length,
  };
}

/** "N operations · M parts · no pending items" callout. */
export function ClosureSummary({ counts }: { counts: ClosureCounts }) {
  const { t } = useTranslation();
  return (
    <p className="rounded-md bg-surface-soft p-2 text-sm font-bold">
      {t('closure.summary', { operations: counts.operations, parts: counts.parts })}
      <span className={counts.pending > 0 ? 'text-warn-ink' : 'text-ok-ink'}>
        {counts.pending > 0
          ? t('closure.pendingCount', { count: counts.pending })
          : t('closure.noPending')}
      </span>
    </p>
  );
}
