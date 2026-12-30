import { useListVisits, type ListVisitsStatus } from '@ge/api-client';
import { Button, StatusBadge, TextField } from '@ge/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/use-session.js';
import { formatInstant, localDayRangeUtc } from '../../time/local-time.js';
import { todayLocal } from '../appointments/use-appointments.js';

const STATUSES: ListVisitsStatus[] = ['open', 'closed', 'canceled'];

/** Visits of one location over a device-local date range, optionally by status. */
export function VisitsPage() {
  const { t, i18n } = useTranslation();
  const { session } = useSession();
  const canOpen = session?.permissions.some((p) => p === 'visit.create') ?? false;
  const [from, setFrom] = useState(() => todayLocal());
  const [to, setTo] = useState(() => todayLocal());
  const [status, setStatus] = useState<ListVisitsStatus | ''>('');
  const locationId = session?.activeLocation?.id;
  const valid = Boolean(from && to && from <= to);
  const list = useListVisits(
    {
      ...(locationId ? { locationId } : {}),
      ...(status ? { status } : {}),
      from: localDayRangeUtc(valid ? from : todayLocal()).from,
      to: localDayRangeUtc(valid ? to : todayLocal()).to,
    },
    { query: { enabled: valid } },
  );

  return (
    <section className="grid gap-3" aria-label={t('frontDesk.visits.listTitle')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-2xl font-extrabold">{t('frontDesk.visits.listTitle')}</h2>
          <p className="text-sm text-ink-2">{t('frontDesk.visits.listSubtitle')}</p>
        </div>
        {canOpen ? (
          <Link to="/intake">
            <Button size="sm" tabIndex={-1}>
              {t('frontDesk.visits.newIntake')}
            </Button>
          </Link>
        ) : null}
      </div>
      <div className="grid gap-3 min-[560px]:grid-cols-2 min-[820px]:grid-cols-3">
        <TextField
          label={t('frontDesk.visits.from')}
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField
          label={t('frontDesk.visits.to')}
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
        <label className="grid gap-1 text-xs font-bold text-ink-2">
          {t('frontDesk.visits.status')}
          <select
            className="rounded-md border border-line bg-surface p-2 text-sm text-ink"
            value={status}
            onChange={(e) => setStatus(STATUSES.find((s) => s === e.target.value) ?? '')}
          >
            <option value="">{t('frontDesk.visits.statusAll')}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`frontDesk.visits.${s}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {list.isPending && valid ? <p className="text-sm">{t('frontDesk.common.loading')}</p> : null}
      {list.data?.length === 0 ? <p className="text-sm">{t('frontDesk.visits.none')}</p> : null}
      <ul className="grid gap-2">
        {list.data?.map((v) => (
          <li key={v.id} className="rounded-lg bg-surface p-3 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link
                to="/visits/$visitId"
                params={{ visitId: v.id }}
                className="font-bold text-brand underline"
              >
                {v.plate} · {v.customerName}
              </Link>
              <StatusBadge
                tone={v.status === 'open' ? 'ok' : v.status === 'closed' ? 'info' : 'err'}
              >
                {t(`frontDesk.visits.${v.status}`)}
              </StatusBadge>
            </div>
            <p className="text-xs text-ink-2">{formatInstant(v.openedAt, i18n.language)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
