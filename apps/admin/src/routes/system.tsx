import { useGetSystemHealth } from '@ge/api-client';
import { StatusBadge } from '@ge/ui';
import { createRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { authedRoute } from './authed.js';

type Tone = 'ok' | 'warn' | 'err';

const TONE: Record<string, Tone> = {
  ok: 'ok',
  disk_low: 'warn',
  dump_stale: 'warn',
  offsite_stale: 'warn',
  stale: 'warn',
  unknown: 'warn',
  dump_failed: 'err',
  offsite_failed: 'err',
};

interface Meter {
  freeBytes: number;
  totalBytes: number;
  freePercent: number;
}

function when(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleString();
}

function DiskMeter({ label, meter }: { label: string; meter: Meter }) {
  const { t } = useTranslation();
  if (meter.totalBytes <= 0) {
    return (
      <li className="rounded-lg bg-surface p-3 shadow-card">
        <strong>{label}</strong>
        <p className="text-sm text-ink-2">{t('admin.system.disk.unavailable')}</p>
      </li>
    );
  }
  const used = Math.min(100, Math.max(0, Math.round(100 - meter.freePercent)));
  return (
    <li className="rounded-lg bg-surface p-3 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{label}</strong>
        <span className="text-sm text-ink-2">{t('admin.system.disk.used', { percent: used })}</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={used}
        className="mt-2 h-2 overflow-hidden rounded-full bg-line"
      >
        <div className="h-full bg-brand" style={{ width: `${used}%` }} />
      </div>
    </li>
  );
}

function SystemPage() {
  const { t } = useTranslation();
  const query = useGetSystemHealth();
  const health = query.data;
  const known = health && health.generatedAt !== null;
  const dumpAt = health ? when(health.dump.lastOkAt) : null;
  const offsiteAt = health ? when(health.offsite.lastOkAt) : null;
  const since = health ? when(health.since) : null;
  return (
    <section className="grid gap-3" aria-label={t('admin.system.title')}>
      <h2 className="text-xl font-extrabold">{t('admin.system.title')}</h2>
      {query.isPending ? <p className="text-sm">{t('auth.loading')}</p> : null}
      {health ? (
        <div className="rounded-lg bg-surface p-3 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span data-testid="system-state">
              <StatusBadge tone={TONE[health.state] ?? 'warn'}>
                {t(`admin.system.state.${health.state}`)}
              </StatusBadge>
            </span>
            {since ? (
              <span className="text-sm text-ink-2">{`${t('admin.system.since')}: ${since}`}</span>
            ) : null}
          </div>
          {health.state === 'unknown' ? (
            <p className="mt-2 text-sm">{t('admin.system.unknown')}</p>
          ) : null}
        </div>
      ) : null}
      {health && known ? (
        <>
          <div className="grid gap-1 rounded-lg bg-surface p-3 text-sm shadow-card">
            <span>{`${t('admin.system.lastDump')}: ${dumpAt ?? t('admin.system.never')}`}</span>
            <span>
              {health.offsite.enabled
                ? `${t('admin.system.lastOffsite')}: ${offsiteAt ?? t('admin.system.never')}`
                : t('admin.system.offsiteDisabled')}
            </span>
            {health.offsite.lastError ? (
              <span className="text-err">{health.offsite.lastError}</span>
            ) : null}
          </div>
          <h3 className="font-extrabold">{t('admin.system.disk.title')}</h3>
          <ul className="grid gap-2">
            <DiskMeter label={t('admin.system.disk.backup')} meter={health.disk.backup} />
            <DiskMeter label={t('admin.system.disk.media')} meter={health.disk.media} />
            <DiskMeter label={t('admin.system.disk.data')} meter={health.disk.data} />
          </ul>
        </>
      ) : null}
    </section>
  );
}

export const systemRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/system',
  component: SystemPage,
});
