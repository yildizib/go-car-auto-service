import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../auth/use-session.js';
import { LocationsTab } from './locations-tab.js';
import { RolesTab } from './roles-tab.js';
import { TemplatesTab } from './templates-tab.js';
import { UsersTab } from './users-tab.js';

type TabId = 'users' | 'roles' | 'locations' | 'templates';
const PERMISSION_FOR: Record<TabId, string> = {
  users: 'user.manage',
  roles: 'role.manage',
  locations: 'location.manage',
  templates: 'template.manage',
};
const ORDER: TabId[] = ['users', 'roles', 'locations', 'templates'];

export function TeamPage() {
  const { t } = useTranslation();
  const { session } = useSession();
  const granted = session?.permissions ?? [];
  const can = (permission: string) => granted.some((p) => p === permission);
  const tabs = ORDER.filter((id) => can(PERMISSION_FOR[id]));
  const [picked, setPicked] = useState<TabId | null>(null);
  const active = picked && tabs.includes(picked) ? picked : (tabs[0] ?? null);

  return (
    <section className="grid gap-3" aria-label={t('team.title')}>
      <h2 className="text-xl font-extrabold">{t('team.title')}</h2>
      <div role="tablist" className="flex gap-2">
        {tabs.map((id) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={active === id}
            onClick={() => setPicked(id)}
            className={
              active === id
                ? 'rounded-md bg-brand px-3 py-2 text-sm font-bold text-white'
                : 'rounded-md bg-surface px-3 py-2 text-sm font-bold text-ink'
            }
          >
            {t(`team.tabs.${id}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {active === 'users' ? (
          <UsersTab canListRoles={can('role.manage')} canListLocations={can('location.manage')} />
        ) : null}
        {active === 'roles' ? <RolesTab /> : null}
        {active === 'locations' ? <LocationsTab /> : null}
        {active === 'templates' ? <TemplatesTab /> : null}
      </div>
    </section>
  );
}
