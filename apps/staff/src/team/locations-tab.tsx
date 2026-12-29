import {
  getListLocationsQueryKey,
  useCreateLocation,
  useListLocations,
  useUpdateLocation,
  type LocationView,
} from '@ge/api-client';
import { Button, StatusBadge } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LocationForm } from './location-form.js';
import { useTeamErrorMessage } from './use-team-error.js';

export function LocationsTab() {
  const { t } = useTranslation();
  const errorMessage = useTeamErrorMessage();
  const queryClient = useQueryClient();
  const roles = useListLocations();
  const [editing, setEditing] = useState<LocationView | 'new' | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: getListLocationsQueryKey() });
  const create = useCreateLocation({ mutation: { onSuccess: () => void refresh() } });
  const update = useUpdateLocation({ mutation: { onSuccess: () => void refresh() } });
  const failure = create.error ?? update.error;
  const done = { onSuccess: () => setEditing(null) };

  const submit = (draft: { name: string; timeZone: string }) => {
    if (editing === 'new') {
      create.mutate({ data: draft }, done);
    } else if (editing) {
      update.mutate({ id: editing.id, data: { ...draft, version: editing.version } }, done);
    }
  };

  const toggle = (r: LocationView) =>
    update.mutate({
      id: r.id,
      data: { status: r.status === 'active' ? 'inactive' : 'active', version: r.version },
    });

  return (
    <div className="grid gap-3">
      {failure ? (
        <p role="alert" className="text-sm font-semibold text-err-ink">
          {errorMessage(failure)}
        </p>
      ) : null}
      {editing ? (
        <LocationForm
          key={editing === 'new' ? 'new' : editing.id}
          location={editing === 'new' ? null : editing}
          pending={create.isPending || update.isPending}
          onSubmit={submit}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div>
          <Button size="sm" onClick={() => setEditing('new')}>
            {t('team.locations.add')}
          </Button>
        </div>
      )}
      {roles.isPending ? <p className="text-sm">{t('team.loading')}</p> : null}
      <ul className="grid gap-2">
        {roles.data?.map((r) => (
          <li key={r.id} className="rounded-lg bg-surface p-3 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong>{r.name}</strong>
                <span className="ml-2 text-sm text-ink-2">{r.timeZone}</span>
              </div>
              <StatusBadge tone={r.status === 'active' ? 'ok' : 'warn'}>
                {t(r.status === 'active' ? 'team.active' : 'team.inactive')}
              </StatusBadge>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                variant="soft"
                size="sm"
                aria-label={`${t('team.edit')} ${r.name}`}
                onClick={() => setEditing(r)}
              >
                {t('team.edit')}
              </Button>
              <Button variant="soft" size="sm" onClick={() => toggle(r)}>
                {t(r.status === 'active' ? 'team.locations.deactivate' : 'team.locations.activate')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
