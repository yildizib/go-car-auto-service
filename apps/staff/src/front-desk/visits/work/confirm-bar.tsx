import { Button } from '@ge/ui';
import { useTranslation } from 'react-i18next';

/** Inline confirmation used before voiding an operation or a part. */
export function ConfirmBar({
  title,
  body,
  pending,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: string;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div role="dialog" aria-label={title} className="grid gap-2 rounded-md bg-bg p-3">
      <strong>{title}</strong>
      <p className="text-sm">{body}</p>
      <div className="flex gap-2">
        <Button size="sm" disabled={pending} onClick={onConfirm}>
          {t('work.confirm')}
        </Button>
        <Button variant="soft" size="sm" onClick={onCancel}>
          {t('work.cancel')}
        </Button>
      </div>
    </div>
  );
}
