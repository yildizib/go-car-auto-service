import {
  getGetVisitQueryKey,
  getListOperationsQueryKey,
  useCancelVisit,
  type VisitDetailView,
} from '@ge/api-client';
import { Button } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useClosureError } from './use-closure-error.js';

/** Cancel the visit with a mandatory reason. */
export function CancelForm({ detail, onDone }: { detail: VisitDetailView; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const errorMessage = useClosureError();
  const [reason, setReason] = useState('');
  const cancel = useCancelVisit({ mutation: { gcTime: 0 } });
  const ready = reason.trim() !== '';

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    cancel.mutate(
      {
        id: detail.visit.id,
        data: { version: detail.visit.version, cancellationReason: reason.trim() },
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
      <label className="grid gap-1 text-xs font-bold text-ink-2">
        {t('closure.cancelReason')}
        <textarea
          className="min-h-16 rounded-md border border-line bg-surface p-2 text-sm font-normal text-ink"
          maxLength={4000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      {cancel.isError ? (
        <p role="alert" className="text-sm font-bold text-err-ink">
          {errorMessage(cancel.error)}
        </p>
      ) : null}
      <Button type="submit" variant="accent" disabled={!ready || cancel.isPending}>
        {t('closure.submitCancel')}
      </Button>
    </form>
  );
}
