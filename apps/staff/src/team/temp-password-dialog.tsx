import { Button } from '@ge/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/** Shows a temporary password exactly once; the caller drops it when this closes. */
export function TempPasswordDialog({
  password,
  onClose,
}: {
  password: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(password).then(() => setCopied(true));
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="temp-password-title"
        className="grid w-full max-w-sm gap-3 rounded-lg bg-surface p-4 shadow-card"
      >
        <h2 id="temp-password-title" className="text-base font-extrabold">
          {t('team.tempPassword.title')}
        </h2>
        <code className="rounded-md bg-bg px-3 py-2 text-center text-lg font-bold">{password}</code>
        <p className="text-sm text-ink-2">{t('team.tempPassword.once')}</p>
        <div className="flex gap-2">
          <Button variant="soft" size="sm" onClick={copy}>
            {copied ? t('team.tempPassword.copied') : t('team.tempPassword.copy')}
          </Button>
          <Button size="sm" onClick={onClose}>
            {t('team.tempPassword.close')}
          </Button>
        </div>
      </div>
    </div>
  );
}
