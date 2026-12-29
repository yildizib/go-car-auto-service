import { usePlatformLogin, usePlatformTotp } from '@ge/api-client';
import { PlatformLoginRequestSchema, PlatformTotpRequestSchema } from '@ge/contracts';
import { Button, StatusBadge, TextField } from '@ge/ui';
import { createRoute, Navigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useApiErrorMessage } from '../auth/error-message.js';
import { useAdminSession } from '../auth/use-admin-session.js';
import { PageCard } from '../layout/page-card.js';
import { rootRoute } from './root.js';

type Errors = Partial<Record<'loginName' | 'password' | 'code', string>>;

function LoginPage() {
  const { t } = useTranslation();
  const { admin, setFromResponse } = useAdminSession();
  const message = useApiErrorMessage();
  // The challenge proves the password step only; it never leaves component state.
  const [challenge, setChallenge] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const login = usePlatformLogin({
    mutation: { onSuccess: (r) => setChallenge(r.challengeToken) },
  });
  const totp = usePlatformTotp({ mutation: { onSuccess: setFromResponse } });

  if (admin) return <Navigate to="/tenants" replace />;

  const required = t('auth.validation.required');

  const onPassword = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = PlatformLoginRequestSchema.safeParse({
      loginName: form.get('loginName'),
      password: form.get('password'),
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === 'loginName' || field === 'password') next[field] ??= required;
      }
      return setErrors(next);
    }
    setErrors({});
    login.mutate({ data: parsed.data });
  };

  const onCode = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = PlatformTotpRequestSchema.safeParse({
      challengeToken: challenge,
      code: form.get('code'),
    });
    if (!parsed.success) return setErrors({ code: required });
    setErrors({});
    totp.mutate({ data: parsed.data });
  };

  return (
    <PageCard title={t('admin.login.title')}>
      <StatusBadge tone="info">{t('admin.login.badge')}</StatusBadge>
      {challenge === null ? (
        <form key="password" onSubmit={onPassword} noValidate className="grid gap-3">
          <TextField
            label={t('auth.loginName')}
            name="loginName"
            autoComplete="username"
            autoCapitalize="none"
            error={errors.loginName}
          />
          <TextField
            label={t('auth.password')}
            name="password"
            type="password"
            autoComplete="current-password"
            error={errors.password}
          />
          {login.isError ? (
            <p role="alert" className="text-sm font-semibold text-err-ink">
              {message(login.error)}
            </p>
          ) : null}
          <Button type="submit" disabled={login.isPending}>
            {t('admin.login.next')}
          </Button>
        </form>
      ) : (
        <form key="code" onSubmit={onCode} noValidate className="grid gap-3">
          <TextField
            label={t('admin.login.code')}
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            error={errors.code}
          />
          {totp.isError ? (
            <p role="alert" className="text-sm font-semibold text-err-ink">
              {message(totp.error)}
            </p>
          ) : null}
          <Button type="submit" disabled={totp.isPending}>
            {t('admin.login.signIn')}
          </Button>
        </form>
      )}
    </PageCard>
  );
}

export const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: LoginPage,
});
