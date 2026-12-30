import { scanIntakePhoto, type IntakeField } from '@ge/api-client';
import { SCAN_UNCERTAIN_BELOW } from '@ge/contracts';
import { Button, TextField } from '@ge/ui';
import { useRef, useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import type { Held } from './capture-state.js';
import { downscaleToJpeg } from './downscale.js';

type Result =
  | { kind: 'idle' }
  | { kind: 'scanning' }
  | { kind: 'candidate'; value: string; confidence: number | null }
  | { kind: 'nothing' | 'unavailable' | 'failed' | 'applied' };

type Props = {
  field: IntakeField;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Called with the photo and OCR proposal after a scan; undefined when no photo is kept. */
  onHeld: (held: Held | undefined) => void;
  /** Offer the camera button; the typed field is always there. */
  canScan: boolean;
  error?: string | undefined;
  inputMode?: ComponentProps<typeof TextField>['inputMode'];
};

/** The existing field plus an optional photo scan. Nothing fills the field until the user says so. */
export function ScanField({
  field,
  label,
  value,
  onChange,
  onHeld,
  canScan,
  error,
  inputMode,
}: Props) {
  const { t } = useTranslation();
  const [result, setResult] = useState<Result>({ kind: 'idle' });
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);

  const scan = async (file: File) => {
    setResult({ kind: 'scanning' });
    try {
      const small = await downscaleToJpeg(file);
      const answer = await scanIntakePhoto(small, field);
      onHeld({ file, candidate: answer.candidate });
      if (!answer.available) return setResult({ kind: 'unavailable' });
      if (answer.candidate === null) return setResult({ kind: 'nothing' });
      setResult({ kind: 'candidate', value: answer.candidate, confidence: answer.confidence });
    } catch {
      onHeld(undefined);
      setResult({ kind: 'failed' });
    }
  };

  const apply = (focus: boolean) => {
    if (result.kind !== 'candidate') return;
    onChange(result.value);
    setResult({ kind: 'applied' });
    if (focus) box.current?.querySelector<HTMLInputElement>('input:not([type=file])')?.focus();
  };

  if (!canScan) {
    return (
      <TextField
        label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        error={error}
        inputMode={inputMode}
      />
    );
  }

  const note: Record<string, string> = {
    nothing: t('frontDesk.scan.nothing'),
    unavailable: t('frontDesk.scan.unavailable'),
    failed: t('frontDesk.scan.failed'),
  };

  return (
    <div ref={box} className="grid gap-2">
      <TextField
        label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        error={error}
        inputMode={inputMode}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="soft"
          size="sm"
          disabled={result.kind === 'scanning'}
          onClick={() => picker.current?.click()}
        >
          {result.kind === 'scanning' ? t('frontDesk.scan.scanning') : t('frontDesk.scan.button')}
        </Button>
        <input
          ref={picker}
          hidden
          type="file"
          accept="image/*"
          capture="environment"
          data-testid={`scan-file-${field}`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void scan(file);
          }}
        />
      </div>
      {result.kind === 'candidate' ? (
        <div role="status" className="flex flex-wrap items-center gap-2 text-sm">
          <strong>{t('frontDesk.scan.candidate', { value: result.value })}</strong>
          {result.confidence !== null && result.confidence < SCAN_UNCERTAIN_BELOW ? (
            <span className="text-xs font-semibold text-warn-ink">
              {t('frontDesk.scan.uncertain')}
            </span>
          ) : null}
          <Button type="button" size="sm" onClick={() => apply(false)}>
            {t('frontDesk.scan.use')}
          </Button>
          <Button type="button" variant="soft" size="sm" onClick={() => apply(true)}>
            {t('frontDesk.scan.edit')}
          </Button>
        </div>
      ) : null}
      {note[result.kind] ? (
        <p role="status" className="text-xs text-ink-2">
          {note[result.kind]}
        </p>
      ) : null}
    </div>
  );
}
