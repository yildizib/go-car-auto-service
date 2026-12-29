import {
  getListUsersQueryKey,
  useCreateUser,
  useListLocations,
  useListRoles,
  useListUsers,
  useResetUserPassword,
  useUpdateUser,
  type UserView,
} from '@ge/api-client';
import { Button, StatusBadge } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TempPasswordDialog } from './temp-password-dialog.js';
import { useTeamErrorMessage } from './use-team-error.js';
import { UserForm, type UserDraft } from './user-form.js';

type Props = { canListRoles: boolean; canListLocations: boolean };

// Passwords must not linger in the mutation cache once the dialog is closed.
const NO_CACHE = { mutation: { gcTime: 0 } } as const;

export function UsersTab({ canListRoles, canListLocations }: Props) {
  const { t } = useTranslation();
  const errorMessage = useTeamErrorMessage();
  const queryClient = useQueryClient();
  const users = useListUsers();
  const roles = useListRoles({ query: { enabled: canListRoles } });
  const locations = useListLocations({ query: { enabled: canListLocations } });
  const [editing, setEditing] = useState<UserView | 'new' | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() });
  const create = useCreateUser({ mutation: { gcTime: 0, onSuccess: () => void refresh() } });
  const update = useUpdateUser({ mutation: { onSuccess: () => void refresh() } });
  const reset = useResetUserPassword(NO_CACHE);

  const password = create.data?.temporaryPassword ?? reset.data?.temporaryPassword ?? null;
  const failure = create.error ?? update.error ?? reset.error;

  const submit = (draft: UserDraft) => {
    if (editing === 'new') {
      create.mutate(
        {
          data: {
            loginName: draft.loginName,
            displayName: draft.displayName,
            roleIds: draft.roleIds,
            locationIds: draft.locationIds,
          },
        },
        { onSuccess: () => setEditing(null) },
      );
    } else if (editing) {
      update.mutate(
        {
          membershipId: editing.membershipId,
          data: {
            displayName: draft.displayName,
            roleIds: draft.roleIds,
            locationIds: draft.locationIds,
            version: editing.version,
          },
        },
        { onSuccess: () => setEditing(null) },
      );
    }
  };

  const toggle = (u: UserView) =>
    update.mutate({
      membershipId: u.membershipId,
      data: { status: u.status === 'active' ? 'inactive' : 'active', version: u.version },
    });

  const closeDialog = () => {
    create.reset();
    reset.reset();
  };

  return (
    <div className="grid gap-3">
      {failure ? (
        <p role="alert" className="text-sm font-semibold text-err-ink">
          {errorMessage(failure)}
        </p>
      ) : null}
      {editing ? (
        <UserForm
          key={editing === 'new' ? 'new' : editing.membershipId}
          user={editing === 'new' ? null : editing}
          roles={roles.data ?? []}
          locations={locations.data ?? []}
          pending={create.isPending || update.isPending}
          onSubmit={submit}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div>
          <Button size="sm" onClick={() => setEditing('new')}>
            {t('team.users.add')}
          </Button>
        </div>
      )}
      {users.isPending ? <p className="text-sm">{t('team.loading')}</p> : null}
      {users.data?.length === 0 ? <p className="text-sm">{t('team.empty')}</p> : null}
      <ul className="grid gap-2">
        {users.data?.map((u) => (
          <li key={u.membershipId} className="rounded-lg bg-surface p-3 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong>{u.displayName}</strong>
                <span className="ml-2 text-sm text-ink-2">{u.loginName}</span>
              </div>
              <StatusBadge tone={u.status === 'active' ? 'ok' : 'warn'}>
                {t(u.status === 'active' ? 'team.active' : 'team.inactive')}
              </StatusBadge>
            </div>
            {u.mustChangePassword ? (
              <p className="text-xs text-ink-2">{t('team.users.mustChange')}</p>
            ) : null}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                variant="soft"
                size="sm"
                aria-label={`${t('team.edit')} ${u.displayName}`}
                onClick={() => setEditing(u)}
              >
                {t('team.edit')}
              </Button>
              <Button variant="soft" size="sm" onClick={() => toggle(u)}>
                {t(u.status === 'active' ? 'team.users.deactivate' : 'team.users.activate')}
              </Button>
              <Button
                variant="soft"
                size="sm"
                onClick={() => reset.mutate({ membershipId: u.membershipId })}
              >
                {t('team.users.resetPassword')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {password ? <TempPasswordDialog password={password} onClose={closeDialog} /> : null}
    </div>
  );
}
