import {
  getGetVisitQueryKey,
  getListOperationsQueryKey,
  useCloseVisit,
  type VisitDetailView,
} from '@ge/api-client';
import { Button, TextField } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ClosureSummary, useClosureCounts } from './closure-summary.js';
import { useClosureError } from './use-closure-error.js';

const AREA = 'min-h-16 rounded-md border border-line bg-surface p-2 text-sm font-normal text-ink';

/** Hand the vehicle over and lock the visit. */
export function CloseForm({ detail, onDone }: { detail: VisitDetailView; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const counts = useClosureCounts(detail.visit.id);
  const errorMessage = useClosureError();
  const dropoff = detail.handovers.find((h) => h.kind === 'dropoff');
  const [summary, setSummary] = useState('');
  const [reason, setReason] = useState('');
  const [pickup, setPickup] = useState(dropoff?.name ?? '');
  const close = useCloseVisit({ mutation: { gcTime: 0 } });
  const needsReason = counts.pending > 0;
  const ready =
    summary.trim() !== '' && pickup.trim() !== '' && (!needsReason || reason.trim() !== '');

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    close.mutate(
      {
        id: detail.visit.id,
        data: {
          version: detail.visit.version,
          resultSummary: summary.trim(),
          pickupName: pickup.trim(),
          ...(needsReason ? { pendingItemsReason: reason.trim() } : {}),
        },
      },
      {
        onSuccess: (updated) => {
          queryClient.setQueryData(getGetVisitQueryKey(detail.visit.id), updated);
          void queryClient.invalidateQueries({
            queryKey: getListOperationsQueryKey(detail.visit.id),
          });
          onDone();
        },
      },
    );
  }

  return (
    <form className="grid gap-3" onSubmit={submit} noValidate>
      <ClosureSummary counts={counts} />
      <label className="grid gap-1 text-xs font-bold text-ink-2">
        {t('closure.resultSummary')}
        <textarea
          className={AREA}
          maxLength={4000}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
        />
      </label>
      {needsReason ? (
        <label className="grid gap-1 text-xs font-bold text-ink-2">
          {t('closure.pendingReason')}
          <textarea
            className={AREA}
            maxLength={4000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      ) : null}
      <TextField
        label={t('closure.pickupName')}
        value={pickup}
        maxLength={200}
        onChange={(e) => setPickup(e.target.value)}
      />
      {close.isError ? (
        <p role="alert" className="text-sm font-bold text-err-ink">
          {errorMessage(close.error)}
        </p>
      ) : null}
      <Button type="submit" variant="accent" disabled={!ready || close.isPending}>
        {t('closure.submitClose')}
      </Button>
    </form>
  );
}
