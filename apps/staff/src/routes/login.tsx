import { useLogin } from '@ge/api-client';
import { LoginRequestSchema } from '@ge/contracts';
import { Button, TextField } from '@ge/ui';
import { createRoute, Navigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useApiErrorMessage } from '../auth/error-message.js';
import { landingFor, useSession } from '../auth/use-session.js';
import { PageCard } from '../layout/page-card.js';
import { rootRoute } from './root.js';

type Errors = Partial<Record<'loginName' | 'password', string>>;

function LoginPage() {
  const { t } = useTranslation();
  const { session, setFromAuthResponse } = useSession();
  const message = useApiErrorMessage();
  const [errors, setErrors] = useState<Errors>({});
  const login = useLogin({ mutation: { onSuccess: setFromAuthResponse } });

  if (session) return <Navigate to={landingFor(session) ?? '/'} replace />;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = LoginRequestSchema.safeParse({
      loginName: form.get('loginName'),
      password: form.get('password'),
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === 'loginName' || field === 'password') {
          next[field] ??= t('auth.validation.required');
        }
      }
      setErrors(next);
      return;
    }
    setErrors({});
    login.mutate({ data: parsed.data });
  };

  return (
    <PageCard title={t('auth.signIn')}>
      <form onSubmit={onSubmit} noValidate className="grid gap-3">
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
          {login.isPending ? t('auth.signingIn') : t('auth.submit')}
        </Button>
      </form>
    </PageCard>
  );
}

export const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: LoginPage,
});
