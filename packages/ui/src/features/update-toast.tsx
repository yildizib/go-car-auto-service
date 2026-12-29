import { useTranslation } from 'react-i18next';
import { Button } from '../components/button.js';

/** Shown when a new service worker is waiting; reloading activates it. */
export function UpdateToast({ onReload }: { onReload: () => void }) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-lg bg-brand px-4 py-3 text-sm font-semibold text-white shadow-pop"
    >
      <span>{t('update.available')}</span>
      <Button variant="accent" size="sm" onClick={onReload}>
        {t('update.reload')}
      </Button>
    </div>
  );
}
