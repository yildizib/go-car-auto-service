import type { LocationView, RoleView, UserView } from '@ge/api-client';
import { Button, TextField } from '@ge/ui';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckList } from './check-list.js';

export type UserDraft = {
  loginName: string;
  displayName: string;
  roleIds: string[];
  locationIds: string[];
};

type Props = {
  user: UserView | null;
  roles: RoleView[];
  locations: LocationView[];
  pending: boolean;
  onSubmit: (draft: UserDraft) => void;
  onCancel: () => void;
};

export function UserForm({ user, roles, locations, pending, onSubmit, onCancel }: Props) {
  const { t } = useTranslation();
  const [loginName, setLoginName] = useState(user?.loginName ?? '');
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [roleIds, setRoleIds] = useState(user?.roleIds ?? []);
  const [locationIds, setLocationIds] = useState(user?.locationIds ?? []);
  const [invalid, setInvalid] = useState<'login' | 'name' | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!user && !loginName.trim()) return setInvalid('login');
    if (!displayName.trim()) return setInvalid('name');
    setInvalid(null);
    onSubmit({
      loginName: loginName.trim(),
      displayName: displayName.trim(),
      roleIds,
      locationIds,
    });
  };
  const required = t('team.errors.nameRequired');

  return (
    <form onSubmit={submit} noValidate className="grid gap-3 rounded-lg bg-surface p-4 shadow-card">
      {user ? null : (
        <TextField
          label={t('team.users.loginName')}
          value={loginName}
          onChange={(e) => setLoginName(e.target.value)}
          error={invalid === 'login' ? required : undefined}
        />
      )}
      <TextField
        label={t('team.users.displayName')}
        value={displayName}
        onChange={(e) => setDisplayName(e.target.value)}
        error={invalid === 'name' ? required : undefined}
      />
      <CheckList
        legend={t('team.users.roles')}
        items={roles.filter((r) => r.status === 'active').map((r) => ({ id: r.id, label: r.name }))}
        selected={roleIds}
        onChange={setRoleIds}
      />
      <CheckList
        legend={t('team.users.locations')}
        items={locations
          .filter((l) => l.status === 'active')
          .map((l) => ({ id: l.id, label: l.name }))}
        selected={locationIds}
        onChange={setLocationIds}
      />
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
