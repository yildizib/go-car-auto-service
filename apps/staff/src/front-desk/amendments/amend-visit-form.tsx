import {
  getGetVisitQueryKey,
  useAmendVisit,
  type AmendVisitRequest,
  type VisitView,
} from '@ge/api-client';
import { TextField } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ChangeList, ReasonFooter, type Change } from './change-list.js';
import { useAmendmentError } from './use-amendment-error.js';

/** Corrects the odometer reading or result summary of a closed visit; shows old → new before saving. */
export function AmendVisitForm({ visit }: { visit: VisitView }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const errorMessage = useAmendmentError();
  const amend = useAmendVisit({ mutation: { gcTime: 0 } });
  const kmNow = visit.odometerKm === null ? '' : String(visit.odometerKm);
  const whyNow = visit.odometerUnavailableReason ?? '';
  const [km, setKm] = useState(kmNow);
  const [why, setWhy] = useState(whyNow);
  const [summary, setSummary] = useState('');
  const [reason, setReason] = useState('');
  const [saved, setSaved] = useState(false);

  const body: Omit<AmendVisitRequest, 'reason' | 'version'> = {};
  const kmChanged = km.trim() !== kmNow;
  const whyChanged = why.trim() !== whyNow;
  let valid = !(kmChanged && whyChanged);
  if (kmChanged) {
    const value = Number(km.trim());
    if (km.trim() !== '' && Number.isInteger(value) && value >= 0) body.odometerKm = value;
    else valid = false;
  }
  if (whyChanged && why.trim() !== '') body.odometerUnavailableReason = why.trim();
  if (summary.trim() !== '') body.resultSummary = summary.trim();
  const ready = valid && Object.keys(body).length > 0;

  const changes: Change[] = [];
  if (body.odometerKm !== undefined)
    changes.push({
      label: t('amendments.fields.odometerKm'),
      before: kmNow || null,
      after: String(body.odometerKm),
    });
  if (body.odometerUnavailableReason !== undefined)
    changes.push({
      label: t('amendments.fields.odometerUnavailableReason'),
      before: whyNow || null,
      after: body.odometerUnavailableReason,
    });
  if (body.resultSummary !== undefined)
    changes.push({
      label: t('amendments.fields.resultSummary'),
      before: null,
      after: body.resultSummary,
    });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || reason.trim() === '') return;
    amend.mutate(
      { id: visit.id, data: { ...body, reason: reason.trim(), version: visit.version } },
      {
        onSuccess: (updated) => {
          queryClient.setQueryData(getGetVisitQueryKey(visit.id), updated);
          void queryClient.invalidateQueries({ queryKey: getGetVisitQueryKey(visit.id) });
          setSaved(true);
          setSummary('');
          setReason('');
        },
      },
    );
  }

  const touch = (set: (value: string) => void) => (value: string) => {
    setSaved(false);
    set(value);
  };

  return (
    <form
      className="grid gap-3 rounded-lg bg-surface p-4 shadow-card"
      onSubmit={submit}
      noValidate
      aria-label={t('amendments.titleVisit')}
    >
      {saved ? (
        <p role="status" className="rounded-md bg-ok-bg p-2 text-sm font-bold text-ok-ink">
          {t('amendments.saved')}
        </p>
      ) : null}
      <TextField
        label={t('amendments.fields.odometerKm')}
        inputMode="numeric"
        value={km}
        onChange={(e) => touch(setKm)(e.target.value)}
      />
      <TextField
        label={t('amendments.fields.odometerUnavailableReason')}
        value={why}
        onChange={(e) => touch(setWhy)(e.target.value)}
      />
      <TextField
        label={t('amendments.fields.resultSummary')}
        value={summary}
        onChange={(e) => touch(setSummary)(e.target.value)}
      />
      <ChangeList changes={changes} />
      <ReasonFooter
        reason={reason}
        onReason={setReason}
        error={amend.isError ? errorMessage(amend.error) : null}
        ready={ready}
        pending={amend.isPending}
      />
    </form>
  );
}
