import { useGetHealth } from '@ge/api-client';
import { useTranslation } from 'react-i18next';
import { StatusBadge } from '../components/status-badge.js';

const POLL_MS = 30_000;

/**
 * Shows API/database reachability. When the service is down it renders a full-width
 * alert banner so the shell never looks like a blank or silently broken page.
 */
export function HealthIndicator() {
  const { t } = useTranslation();
  const { data, isPending, isError } = useGetHealth({
    query: { refetchInterval: POLL_MS, refetchOnReconnect: true, retry: false },
  });

  if (isPending) {
    return <StatusBadge tone="info">{t('status.checking')}</StatusBadge>;
  }
  if (isError || data.db !== 'up') {
    return (
      <div
        role="alert"
        className="fixed inset-x-0 top-0 z-50 bg-err-bg px-4 py-2 text-center text-sm font-bold text-err-ink shadow-card"
      >
        {t('status.unavailable')}
      </div>
    );
  }
  return <StatusBadge tone="ok">{t('status.ok')}</StatusBadge>;
}
