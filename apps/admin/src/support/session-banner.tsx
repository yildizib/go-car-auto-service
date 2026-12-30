import type { SupportSession } from '@ge/api-client';
import { Button } from '@ge/ui';
import { useTranslation } from 'react-i18next';
import { formatRemaining } from './use-countdown.js';

export function SessionBanner({
  session,
  remainingMs,
  ending,
  onEnd,
}: {
  session: SupportSession;
  remainingMs: number;
  ending: boolean;
  onEnd: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warn-bg p-3 text-warn-ink"
    >
      <div className="grid gap-0.5">
        <strong>{session.tenantName}</strong>
        <span className="text-sm">{session.reason}</span>
        <span className="text-sm font-bold">
          {t('admin.support.banner.endsIn', { time: formatRemaining(remainingMs) })}
        </span>
      </div>
      <Button variant="ghost" size="sm" disabled={ending} onClick={onEnd}>
        {t('admin.support.banner.end')}
      </Button>
    </div>
  );
}
