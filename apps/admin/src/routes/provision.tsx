import { getListTenantsQueryKey, useProvisionTenant } from '@ge/api-client';
import { ProvisionTenantRequestSchema } from '@ge/contracts';
import { Button, TextField } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { createRoute } from '@tanstack/react-router';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { codeOf } from '../auth/error-message.js';
import { authedRoute } from './authed.js';

type Field = 'name' | 'locationName' | 'adminLogin' | 'adminName';
type Errors = Partial<Record<Field, string>>;

const FIELD_FOR_PATH: Record<string, Field> = {
  name: 'name',
  'location.name': 'locationName',
  'admin.loginName': 'adminLogin',
  'admin.displayName': 'adminName',
};

function ProvisionPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const zones = useMemo(() => ['UTC', ...Intl.supportedValuesOf('timeZone')], []);
  const [errors, setErrors] = useState<Errors>({});
  const [copied, setCopied] = useState(false);
  // gcTime 0 plus reset() keeps the password out of the cache once this view is left.
  const provision = useProvisionTenant({
    mutation: {
      gcTime: 0,
      onSuccess: () => void queryClient.invalidateQueries({ queryKey: getListTenantsQueryKey() }),
    },
  });
  const { reset } = provision;
  useEffect(() => reset, [reset]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = ProvisionTenantRequestSchema.safeParse({
      name: form.get('name'),
      defaultLocale: form.get('defaultLocale'),
      location: { name: form.get('locationName'), timeZone: form.get('timeZone') },
      admin: { loginName: form.get('adminLogin'), displayName: form.get('adminName') },
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const field = FIELD_FOR_PATH[issue.path.join('.')];
        if (field) next[field] ??= t('auth.validation.required');
      }
      return setErrors(next);
    }
    setErrors({});
    provision.mutate({ data: parsed.data });
  };

  if (provision.data) {
    const done = provision.data;
    return (
      <section className="grid max-w-sm gap-3 rounded-lg bg-surface p-4 shadow-card">
        <h2 className="text-xl font-extrabold">{t('admin.provision.done.title')}</h2>
        <p className="text-sm">
          {t('admin.provision.done.login')}: <strong>{done.adminLoginName}</strong>
        </p>
        <p className="text-sm">{t('admin.provision.done.password')}</p>
        <code className="rounded-md bg-bg px-3 py-2 text-center text-lg font-bold">
          {done.temporaryPassword}
        </code>
        <p className="text-sm text-ink-2">{t('admin.provision.done.once')}</p>
        <div className="flex gap-2">
          <Button
            variant="soft"
            size="sm"
            onClick={() =>
              void navigator.clipboard
                ?.writeText(done.temporaryPassword)
                .then(() => setCopied(true))
            }
          >
            {copied ? t('admin.provision.done.copied') : t('admin.provision.done.copy')}
          </Button>
          <Button size="sm" onClick={() => reset()}>
            {t('admin.provision.done.close')}
          </Button>
        </div>
      </section>
    );
  }

  const taken = codeOf(provision.error) === 'login_taken';
  const adminLoginError = taken ? t('admin.provision.errors.login_taken') : errors.adminLogin;

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="grid max-w-sm gap-3 rounded-lg bg-surface p-4 shadow-card"
    >
      <h2 className="text-xl font-extrabold">{t('admin.provision.title')}</h2>
      <TextField label={t('admin.provision.name')} name="name" error={errors.name} />
      <div className="grid gap-1">
        <label htmlFor="default-locale" className="text-xs font-bold text-ink-2">
          {t('admin.provision.locale')}
        </label>
        <select
          id="default-locale"
          name="defaultLocale"
          defaultValue="tr"
          className="min-h-[38px] rounded-md border border-line bg-surface px-3 py-2 text-sm"
        >
          {(['tr', 'en', 'es'] as const).map((l) => (
            <option key={l} value={l}>
              {t(`language.${l}`)}
            </option>
          ))}
        </select>
      </div>
      <TextField
        label={t('admin.provision.locationName')}
        name="locationName"
        error={errors.locationName}
      />
      <div className="grid gap-1">
        <label htmlFor="provision-time-zone" className="text-xs font-bold text-ink-2">
          {t('admin.provision.timeZone')}
        </label>
        <select
          id="provision-time-zone"
          name="timeZone"
          defaultValue="Europe/Istanbul"
          className="min-h-[38px] rounded-md border border-line bg-surface px-3 py-2 text-sm"
        >
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </select>
      </div>
      <TextField
        label={t('admin.provision.adminLogin')}
        name="adminLogin"
        autoCapitalize="none"
        error={adminLoginError}
      />
      <TextField label={t('admin.provision.adminName')} name="adminName" error={errors.adminName} />
      {provision.isError && !taken ? (
        <p role="alert" className="text-sm font-semibold text-err-ink">
          {t('admin.provision.errors.generic')}
        </p>
      ) : null}
      <Button type="submit" disabled={provision.isPending}>
        {provision.isPending ? t('admin.provision.submitting') : t('admin.provision.submit')}
      </Button>
    </form>
  );
}

export const provisionRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/provision',
  component: ProvisionPage,
});
