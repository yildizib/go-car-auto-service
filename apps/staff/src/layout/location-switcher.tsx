import { useSelectLocation } from '@ge/api-client';
import { useQueryClient } from '@tanstack/react-query';
import type { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../auth/use-session.js';

/** Header control for the active location; a plain label when the user has just one. */
export function LocationSwitcher() {
  const { t } = useTranslation();
  const { session, setFromAuthResponse } = useSession();
  const queryClient = useQueryClient();
  const select = useSelectLocation({
    mutation: {
      onSuccess: (response) => {
        setFromAuthResponse(response);
        void queryClient.invalidateQueries();
      },
    },
  });

  const active = session?.activeLocation;
  if (!session || !active) return null;
  if (session.locations.length < 2) {
    return <span className="text-sm font-semibold">{active.name}</span>;
  }

  const onChange = (event: ChangeEvent<HTMLSelectElement>) => {
    select.mutate({ data: { locationId: event.target.value } });
  };

  return (
    <label>
      <span className="sr-only">{t('location.label')}</span>
      <select
        aria-label={t('location.label')}
        value={active.id}
        onChange={onChange}
        disabled={select.isPending}
        className="rounded-md border border-line bg-surface px-2 py-1 text-sm font-semibold text-ink"
      >
        {session.locations.map((location) => (
          <option key={location.id} value={location.id}>
            {location.name}
          </option>
        ))}
      </select>
    </label>
  );
}
