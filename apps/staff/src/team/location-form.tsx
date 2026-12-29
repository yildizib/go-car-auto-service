import type { LocationView } from '@ge/api-client';
import { Button, TextField } from '@ge/ui';
import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

type Props = {
  location: LocationView | null;
  pending: boolean;
  onSubmit: (draft: { name: string; timeZone: string }) => void;
  onCancel: () => void;
};

export function LocationForm({ location, pending, onSubmit, onCancel }: Props) {
  const { t } = useTranslation();
  const zones = useMemo(() => ['UTC', ...Intl.supportedValuesOf('timeZone')], []);
  const [name, setName] = useState(location?.name ?? '');
  const [timeZone, setTimeZone] = useState(location?.timeZone ?? 'Europe/Istanbul');
  const [invalid, setInvalid] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return setInvalid(true);
    setInvalid(false);
    onSubmit({ name: name.trim(), timeZone });
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-3 rounded-lg bg-surface p-4 shadow-card">
      <TextField
        label={t('team.locations.name')}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={invalid ? t('team.errors.nameRequired') : undefined}
      />
      <div className="grid gap-1">
        <label htmlFor="location-time-zone" className="text-xs font-bold text-ink-2">
          {t('team.locations.timeZone')}
        </label>
        <select
          id="location-time-zone"
          value={timeZone}
          onChange={(e) => setTimeZone(e.target.value)}
          className="min-h-[38px] rounded-md border border-line bg-surface px-3 py-2 text-sm"
        >
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </select>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {t('team.save')}
        </Button>
        <Button type="button" variant="soft" size="sm" onClick={onCancel}>
          {t('team.cancel')}
        </Button>
      </div>
    </form>
  );
}
