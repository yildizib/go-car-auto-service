import { useGetHomeSummary, type AppointmentView, type HomeVisit } from '@ge/api-client';
import { Button, cn } from '@ge/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { formatInstant } from '../../time/local-time.js';

const CARD = 'rounded-lg bg-surface p-4 shadow-card';

function Kpi(props: { label: string; value: ReactNode; sub: string; brand?: boolean }) {
  return (
    <div className={cn(CARD, props.brand && 'bg-brand text-white')}>
      <div className={cn('text-xs font-semibold', props.brand ? 'text-white/70' : 'text-muted')}>
        {props.label}
      </div>
      <div className="my-1.5 text-[clamp(26px,3vw,34px)] font-extrabold tracking-tight">
        {props.value}
      </div>
      <div
        className={cn('text-[11.5px] font-semibold', props.brand ? 'text-accent' : 'text-ok-ink')}
      >
        {props.sub}
      </div>
    </div>
  );
}

function VisitRow({ v, lang, label }: { v: HomeVisit; lang: string; label: string }) {
  return (
    <li className="rounded-md border border-line p-3">
      <p className="font-bold">{v.plate}</p>
      <p className="text-xs text-ink-2">
        {v.customerName}
        {v.odometerKm === null ? '' : ` · ${v.odometerKm.toLocaleString(lang)} km`}
      </p>
      <p className="text-xs text-ink-2">{formatInstant(v.openedAt, lang)}</p>
      <Link
        to="/visits/$visitId"
        params={{ visitId: v.id }}
        className="mt-2 inline-block text-sm font-bold text-brand"
      >
        {label}
      </Link>
    </li>
  );
}

function AppointmentRow(props: { a: AppointmentView; lang: string; canIntake: boolean }) {
  const { t } = useTranslation();
  const { a } = props;
  const who = [a.customer?.label, a.vehicle?.label].filter(Boolean).join(' · ');
  return (
    <li className="rounded-md border border-line p-3">
      <p className="font-bold">{who || '—'}</p>
      <p className="text-xs text-ink-2">{formatInstant(a.scheduledAt, props.lang)}</p>
      {a.note ? <p className="text-xs text-ink-2">{a.note}</p> : null}
      {props.canIntake ? (
        <Link to="/intake" search={{ appointmentId: a.id }} className="mt-2 inline-block">
          <Button size="sm" tabIndex={-1}>
            {t('frontDesk.home.lists.checkIn')}
          </Button>
        </Link>
      ) : null}
    </li>
  );
}

/** Cards and short lists for the signed-in location; the server omits what the caller may not read. */
export function HomeSummaryPanel({ canIntake }: { canIntake: boolean }) {
  const { t, i18n } = useTranslation();
  const q = useGetHomeSummary();

  if (q.isPending) {
    return (
      <div
        aria-busy="true"
        className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-2 min-[900px]:grid-cols-4"
      >
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={cn(CARD, 'h-24 animate-pulse')} />
        ))}
      </div>
    );
  }
  if (q.isError) {
    return (
      <div className={cn(CARD, 'flex flex-wrap items-center gap-3')}>
        <p role="alert" className="text-sm font-bold text-err-ink">
          {t('frontDesk.home.error')}
        </p>
        <Button size="sm" variant="soft" onClick={() => void q.refetch()}>
          {t('frontDesk.home.retry')}
        </Button>
      </div>
    );
  }

  const s = q.data;
  const reg = s.registry;
  const hasRegistry = reg?.vehicles !== undefined || reg?.customers !== undefined;
  const hasCards =
    Boolean(s.openVisitsHere ?? s.scheduledAppointments ?? s.openVisitsTenant) || hasRegistry;

  return (
    <>
      {hasCards ? (
        <div
          data-testid="home-cards"
          className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-2 min-[900px]:grid-cols-4"
        >
          {s.openVisitsHere ? (
            <Kpi
              label={t('frontDesk.home.cards.openHere')}
              value={s.openVisitsHere.count}
              sub={t('frontDesk.home.cards.allLocations')}
            />
          ) : null}
          {s.scheduledAppointments ? (
            <Kpi
              label={t('frontDesk.home.cards.scheduled')}
              value={s.scheduledAppointments.count}
              sub={t('frontDesk.home.cards.checkInHint')}
            />
          ) : null}
          {s.openVisitsTenant ? (
            <Kpi
              label={t('frontDesk.home.cards.openTenant')}
              value={s.openVisitsTenant.count}
              sub={t('frontDesk.home.cards.allLocations')}
            />
          ) : null}
          {hasRegistry ? (
            <Kpi
              brand
              label={t('frontDesk.home.cards.registry')}
              value={`${reg?.vehicles ?? '—'} / ${reg?.customers ?? '—'}`}
              sub={t('frontDesk.home.cards.search')}
            />
          ) : null}
        </div>
      ) : null}
      {(s.scheduledAppointments ?? s.openVisitsHere) ? (
        <div className="grid gap-3 min-[900px]:grid-cols-2">
          {s.scheduledAppointments ? (
            <section className={CARD} aria-labelledby="home-appts">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 id="home-appts" className="text-base font-extrabold">
                  {t('frontDesk.home.lists.appointments')}
                </h3>
                <Link to="/appointments" className="text-sm font-bold text-brand">
                  {t('frontDesk.home.lists.all')}
                </Link>
              </div>
              {s.scheduledAppointments.items.length === 0 ? (
                <p className="text-sm text-muted">{t('frontDesk.home.lists.noAppointments')}</p>
              ) : (
                <ul className="grid gap-2">
                  {s.scheduledAppointments.items.map((a) => (
                    <AppointmentRow key={a.id} a={a} lang={i18n.language} canIntake={canIntake} />
                  ))}
                </ul>
              )}
            </section>
          ) : null}
          {s.openVisitsHere ? (
            <section className={CARD} aria-labelledby="home-visits">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 id="home-visits" className="text-base font-extrabold">
                  {t('frontDesk.home.lists.openVisits')}
                </h3>
                <Link to="/visits" className="text-sm font-bold text-brand">
                  {t('frontDesk.home.lists.all')}
                </Link>
              </div>
              {s.openVisitsHere.items.length === 0 ? (
                <p className="text-sm text-muted">{t('frontDesk.home.lists.noVisits')}</p>
              ) : (
                <ul className="grid gap-2">
                  {s.openVisitsHere.items.map((v) => (
                    <VisitRow
                      key={v.id}
                      v={v}
                      lang={i18n.language}
                      label={t('frontDesk.home.lists.open')}
                    />
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
