import {
  getListRolesQueryKey,
  useCreateRole,
  useListRoles,
  useUpdateRole,
  type RoleView,
} from '@ge/api-client';
import { Button, StatusBadge } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RoleForm } from './role-form.js';
import { useTeamErrorMessage } from './use-team-error.js';

export function RolesTab() {
  const { t } = useTranslation();
  const errorMessage = useTeamErrorMessage();
  const queryClient = useQueryClient();
  const roles = useListRoles();
  const [editing, setEditing] = useState<RoleView | 'new' | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: getListRolesQueryKey() });
  const create = useCreateRole({ mutation: { onSuccess: () => void refresh() } });
  const update = useUpdateRole({ mutation: { onSuccess: () => void refresh() } });
  const failure = create.error ?? update.error;
  const done = { onSuccess: () => setEditing(null) };

  const submit = (draft: { name: string; permissions: string[] }) => {
    const permissions = draft.permissions as RoleView['permissions'];
    if (editing === 'new') {
      create.mutate({ data: { name: draft.name, permissions } }, done);
    } else if (editing) {
      update.mutate(
        { id: editing.id, data: { name: draft.name, permissions, version: editing.version } },
        done,
      );
    }
  };

  const toggle = (r: RoleView) =>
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
        <RoleForm
          key={editing === 'new' ? 'new' : editing.id}
          role={editing === 'new' ? null : editing}
          pending={create.isPending || update.isPending}
          onSubmit={submit}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div>
          <Button size="sm" onClick={() => setEditing('new')}>
            {t('team.roles.add')}
          </Button>
        </div>
      )}
      {roles.isPending ? <p className="text-sm">{t('team.loading')}</p> : null}
      <ul className="grid gap-2">
        {roles.data?.map((r) => (
          <li key={r.id} className="rounded-lg bg-surface p-3 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{r.name}</strong>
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
              {r.protectedAdmin ? null : (
                <Button variant="soft" size="sm" onClick={() => toggle(r)}>
                  {t(r.status === 'active' ? 'team.roles.deactivate' : 'team.roles.activate')}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
