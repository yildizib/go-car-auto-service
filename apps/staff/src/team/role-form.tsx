import { PERMISSION_GROUPS } from '@ge/contracts';
import type { RoleView } from '@ge/api-client';
import { Button, TextField } from '@ge/ui';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckList } from './check-list.js';

type Props = {
  role: RoleView | null;
  pending: boolean;
  onSubmit: (draft: { name: string; permissions: string[] }) => void;
  onCancel: () => void;
};

export function RoleForm({ role, pending, onSubmit, onCancel }: Props) {
  const { t } = useTranslation();
  const locked = role?.protectedAdmin ?? false;
  const [name, setName] = useState(role?.name ?? '');
  const [permissions, setPermissions] = useState<string[]>(role?.permissions ?? []);
  const [invalid, setInvalid] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return setInvalid(true);
    setInvalid(false);
    onSubmit({ name: name.trim(), permissions });
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-3 rounded-lg bg-surface p-4 shadow-card">
      {locked ? (
        <p className="text-sm font-semibold text-ink-2">{t('team.roles.protected')}</p>
      ) : null}
      <TextField
        label={t('team.roles.name')}
        value={name}
        disabled={locked}
        onChange={(e) => setName(e.target.value)}
        error={invalid ? t('team.errors.nameRequired') : undefined}
      />
      <p className="text-xs font-bold text-ink-2">{t('team.roles.permissions')}</p>
      {Object.entries(PERMISSION_GROUPS).map(([group, keys]) => (
        <CheckList
          key={group}
          legend={t(`team.roles.group.${group}`)}
          items={keys.map((key) => ({ id: key, label: key }))}
          selected={permissions}
          onChange={setPermissions}
          disabled={locked}
        />
      ))}
      <div className="flex gap-2">
        {locked ? null : (
          <Button type="submit" size="sm" disabled={pending}>
            {t('team.save')}
          </Button>
        )}
        <Button type="button" variant="soft" size="sm" onClick={onCancel}>
          {t('team.cancel')}
        </Button>
      </div>
    </form>
  );
}
