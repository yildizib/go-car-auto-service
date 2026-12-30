import { StatusBadge, Button, TextField } from '@ge/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatInstant } from '../../../time/local-time.js';
import { useMediaBlobUrl } from './use-media-blob-url.js';

/** One live photo: thumbnail from the authenticated route, target, actor, date and an optional void control. */
export function PhotoItem({
  linkId,
  target,
  addedBy,
  createdAt,
  canVoid,
  pending,
  onVoid,
}: {
  linkId: string;
  target: string;
  addedBy: string;
  createdAt: string;
  canVoid: boolean;
  pending: boolean;
  onVoid: (reason: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const blob = useMediaBlobUrl(linkId);
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <article className="grid gap-2 rounded-lg border border-line p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <strong>▧ {t('photos.file')}</strong>
        <StatusBadge tone="info">{target}</StatusBadge>
      </div>
      {blob.url ? (
        <img
          src={blob.url}
          alt={t('photos.thumbAlt', { target })}
          className="max-h-48 w-full rounded-md object-cover"
        />
      ) : (
        <p className="text-xs text-ink-2">
          {blob.failed ? t('photos.errors.thumbFailed') : t('photos.loading')}
        </p>
      )}
      <p className="text-xs text-ink-2">
        {addedBy} · {formatInstant(createdAt, i18n.language)}
      </p>
      {canVoid && !voiding ? (
        <div>
          <Button size="sm" variant="soft" onClick={() => setVoiding(true)}>
            {t('photos.void')}
          </Button>
        </div>
      ) : null}
      {voiding ? (
        <div className="grid gap-2 rounded-md bg-bg p-3">
          <TextField
            label={t('photos.voidReason')}
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={pending || reason.trim() === ''}
              onClick={() => onVoid(reason.trim())}
            >
              {t('photos.voidConfirm')}
            </Button>
            <Button size="sm" variant="soft" onClick={() => setVoiding(false)}>
              {t('photos.voidCancel')}
            </Button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
