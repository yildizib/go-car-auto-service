import { useChangePassword } from '@ge/api-client';
import { PasswordChangeRequestSchema, MIN_PASSWORD_LENGTH } from '@ge/contracts';
import { Button, TextField } from '@ge/ui';
import { createRoute, Navigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useApiErrorMessage } from '../auth/error-message.js';
import { landingFor, useSession } from '../auth/use-session.js';
import { PageCard } from '../layout/page-card.js';
import { rootRoute } from './root.js';

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

type Field = 'currentPassword' | 'newPassword' | 'confirm';
type Errors = Partial<Record<Field, string>>;

function ChangePasswordPage() {
  const { t } = useTranslation();
  const { session, setFromAuthResponse } = useSession();
  const message = useApiErrorMessage();
  const [errors, setErrors] = useState<Errors>({});
  const change = useChangePassword({ mutation: { onSuccess: setFromAuthResponse } });

  const target = landingFor(session);
  if (target !== '/change-password') return <Navigate to={target ?? '/'} replace />;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const currentPassword = text(form, 'currentPassword');
    const newPassword = text(form, 'newPassword');
    const confirm = text(form, 'confirm');
    const next: Errors = {};
    const parsed = PasswordChangeRequestSchema.safeParse({ currentPassword, newPassword });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field !== 'currentPassword' && field !== 'newPassword') continue;
        const empty = (field === 'currentPassword' ? currentPassword : newPassword) === '';
        next[field] ??=
          issue.code === 'custom'
            ? t('auth.validation.passwordSame')
            : empty || field === 'currentPassword'
              ? t('auth.validation.required')
              : t('auth.validation.passwordTooShort', { count: MIN_PASSWORD_LENGTH });
      }
    }
    if (confirm !== newPassword) next.confirm = t('auth.validation.passwordMismatch');
    setErrors(next);
    if (parsed.success && !next.confirm) change.mutate({ data: parsed.data });
  };

  return (
    <PageCard title={t('auth.changePassword.title')} intro={t('auth.changePassword.intro')}>
      <form onSubmit={onSubmit} noValidate className="grid gap-3">
        <TextField
          label={t('auth.changePassword.current')}
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          error={errors.currentPassword}
        />
        <TextField
          label={t('auth.changePassword.new')}
          name="newPassword"
          type="password"
          autoComplete="new-password"
          error={errors.newPassword}
        />
        <TextField
          label={t('auth.changePassword.confirm')}
          name="confirm"
          type="password"
          autoComplete="new-password"
          error={errors.confirm}
        />
        {change.isError ? (
          <p role="alert" className="text-sm font-semibold text-err-ink">
            {message(change.error)}
          </p>
        ) : null}
        <Button type="submit" disabled={change.isPending}>
          {t('auth.changePassword.submit')}
        </Button>
      </form>
    </PageCard>
  );
}

export const changePasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/change-password',
  component: ChangePasswordPage,
});
