import { Button } from '@ge/ui';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

/** Client-side guard only; the server stays the authority (10 MB, image sniffing). */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

const HEIC_NAME = /\.(heic|heif)$/i;
const isImage = (file: File) => file.type.startsWith('image/') || HEIC_NAME.test(file.name);

export interface PhotoTarget {
  id: string;
  label: string;
}

/** Choose where a photo belongs, pick or shoot a file, preview it and send it. */
export function PhotoForm({
  targets,
  pending,
  error,
  onSubmit,
}: {
  targets: PhotoTarget[];
  pending: boolean;
  error: string | null;
  onSubmit: (file: File, operationId: string | undefined) => void;
}) {
  const { t } = useTranslation();
  const [target, setTarget] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  const choose = (chosen: File | undefined) => {
    setLocalError(null);
    if (!chosen) return setFile(null);
    if (!isImage(chosen)) {
      setFile(null);
      return setLocalError(t('photos.errors.not_an_image'));
    }
    if (chosen.size > MAX_PHOTO_BYTES) {
      setFile(null);
      return setLocalError(t('photos.errors.file_too_large'));
    }
    setFile(chosen);
  };

  const shown = localError ?? error;
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!file) return;
        onSubmit(file, target === '' ? undefined : target);
        setFile(null);
        (e.currentTarget.elements.namedItem('file') as HTMLInputElement).value = '';
      }}
    >
      <div className="grid gap-1">
        <label htmlFor="photo-target" className="text-xs font-bold text-ink-2">
          {t('photos.attachTo')}
        </label>
        <select
          id="photo-target"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          className="min-h-[38px] rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
        >
          <option value="">{t('photos.attachIntake')}</option>
          {targets.map((option) => (
            <option key={option.id} value={option.id}>
              {t('photos.attachOperation', { title: option.label })}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1">
        <label htmlFor="photo-file" className="text-xs font-bold text-ink-2">
          {t('photos.file')}
        </label>
        <input
          id="photo-file"
          name="file"
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => choose(e.target.files?.[0])}
          className="min-h-[38px] rounded-md border border-line bg-surface px-3 py-2 text-sm"
        />
      </div>
      {preview ? (
        <img
          src={preview}
          alt={t('photos.previewAlt')}
          className="max-h-40 w-full rounded-md object-cover"
        />
      ) : null}
      {shown ? (
        <p role="alert" className="text-xs font-semibold text-err-ink">
          {shown}
        </p>
      ) : null}
      <div>
        <Button type="submit" size="sm" variant="soft" disabled={pending || !file}>
          <span aria-hidden="true">＋ </span>
          {pending ? t('photos.adding') : t('photos.add')}
        </Button>
      </div>
    </form>
  );
}
