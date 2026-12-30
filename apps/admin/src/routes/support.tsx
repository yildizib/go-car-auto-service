import {
  getListSupportSessionsQueryKey,
  useListSupportSessions,
  useListTenants,
  useStartSupportSession,
} from '@ge/api-client';
import { Button, StatusBadge, TextField } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { createRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { codeOf } from '../auth/error-message.js';
import { authedRoute } from './authed.js';

const TONE = { active: 'ok', ended: 'info', expired: 'warn' } as const;
const MIN_REASON = 10;

function SupportPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const tenants = useListTenants();
  const sessions = useListSupportSessions();
  const [tenantId, setTenantId] = useState('');
  const [reason, setReason] = useState('');
  const [minutes, setMinutes] = useState('60');
  const start = useStartSupportSession({
    mutation: {
      onSuccess: (created) => {
        void queryClient.invalidateQueries({ queryKey: getListSupportSessionsQueryKey() });
        void navigate({ to: '/support/$sessionId', params: { sessionId: created.id } });
      },
    },
  });
  const durationMinutes = Number(minutes);
  const valid =
    tenantId !== '' &&
    reason.trim().length >= MIN_REASON &&
    Number.isInteger(durationMinutes) &&
    durationMinutes >= 5 &&
    durationMinutes <= 240;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (valid) start.mutate({ data: { tenantId, reason: reason.trim(), durationMinutes } });
  };

  return (
    <section className="grid gap-4" aria-label={t('admin.support.title')}>
      <h2 className="text-xl font-extrabold">{t('admin.support.title')}</h2>
      <form
        onSubmit={onSubmit}
        className="grid max-w-sm gap-3 rounded-lg bg-surface p-4 shadow-card"
      >
        <div className="grid gap-1">
          <label htmlFor="support-tenant" className="text-xs font-bold text-ink-2">
            {t('admin.support.start.tenant')}
          </label>
          <select
            id="support-tenant"
            value={tenantId}
            onChange={(e) => setTenantId(e.target.value)}
            className="min-h-[38px] rounded-md border border-line bg-surface px-3 py-2 text-sm"
          >
            <option value="" />
            {tenants.data?.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>
                {tenant.name}
              </option>
            ))}
          </select>
        </div>
        <TextField
          label={t('admin.support.start.reason')}
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
        />
        <TextField
          label={t('admin.support.start.duration')}
          type="number"
          inputMode="numeric"
          min={5}
          max={240}
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
        />
        {start.isError ? (
          <p role="alert" className="text-sm font-semibold text-err-ink">
            {codeOf(start.error) === 'too_many_sessions'
              ? t('admin.support.error.tooMany')
              : t('auth.errors.generic')}
          </p>
        ) : null}
        <Button type="submit" disabled={!valid || start.isPending}>
          {t('admin.support.start.submit')}
        </Button>
      </form>
      {sessions.data?.length === 0 ? <p className="text-sm">{t('admin.support.empty')}</p> : null}
      <ul className="grid gap-2">
        {sessions.data?.map((s) => (
          <li key={s.id} className="rounded-lg bg-surface p-3 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link
                to="/support/$sessionId"
                params={{ sessionId: s.id }}
                className="font-bold underline"
              >
                {s.tenantName}
              </Link>
              <StatusBadge tone={TONE[s.state]}>{t(`admin.support.state.${s.state}`)}</StatusBadge>
            </div>
            <p className="mt-1 text-sm text-ink-2">{s.reason}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export const supportRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/support',
  component: SupportPage,
});
