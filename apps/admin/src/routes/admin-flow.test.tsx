import { resources } from '@ge/i18n';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bodiesOf, json, renderApp, session, stubApi } from '../testing/render-app.js';

const tr = resources.tr.common;
const REFRESH = 'POST /api/v1/platform/auth/refresh';
const signedOut = () => json(401, { code: 'invalid_credentials' });

const tenant = {
  id: '88888888-8888-4888-8888-888888888888',
  name: 'Go Electric Kadıköy',
  status: 'active',
  defaultLocale: 'tr',
  locationCount: 2,
  activeUserCount: 5,
  createdAt: '2026-12-01T10:00:00.000Z',
};

describe('platform admin app', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('password step then TOTP step signs in', async () => {
    const mock = stubApi({
      [REFRESH]: signedOut,
      'POST /api/v1/platform/auth/login': () => json(200, { challengeToken: 'challenge-1' }),
      'POST /api/v1/platform/auth/totp': () => json(200, session()),
      'GET /api/v1/platform/tenants': () => json(200, [tenant]),
    });
    renderApp('/admin/login');
    const u = userEvent.setup();
    await u.type(await screen.findByLabelText(tr.auth.loginName), 'platform-admin');
    await u.type(screen.getByLabelText(tr.auth.password), 'a-long-password');
    await u.click(screen.getByRole('button', { name: tr.admin.login.next }));
    const code = await screen.findByLabelText(tr.admin.login.code);
    expect(code).toHaveAttribute('inputmode', 'numeric');
    expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    await u.type(code, '482910');
    await u.click(screen.getByRole('button', { name: tr.admin.login.signIn }));
    expect(await screen.findByText('Go Electric Kadıköy')).toBeInTheDocument();
    expect(bodiesOf(mock, 'POST /api/v1/platform/auth/totp')).toEqual([
      { challengeToken: 'challenge-1', code: '482910' },
    ]);
  });

  it('wrong code shows error and stays on TOTP step', async () => {
    stubApi({
      [REFRESH]: signedOut,
      'POST /api/v1/platform/auth/login': () => json(200, { challengeToken: 'challenge-1' }),
      'POST /api/v1/platform/auth/totp': signedOut,
    });
    renderApp('/admin/login');
    const u = userEvent.setup();
    await u.type(await screen.findByLabelText(tr.auth.loginName), 'platform-admin');
    await u.type(screen.getByLabelText(tr.auth.password), 'a-long-password');
    await u.click(screen.getByRole('button', { name: tr.admin.login.next }));
    await u.type(await screen.findByLabelText(tr.admin.login.code), '000000');
    await u.click(screen.getByRole('button', { name: tr.admin.login.signIn }));
    expect(await screen.findByRole('alert')).toHaveTextContent(tr.auth.errors.invalid_credentials);
    expect(screen.getByLabelText(tr.admin.login.code)).toBeInTheDocument();
  });

  it('tenants list renders counts', async () => {
    stubApi({
      [REFRESH]: () => json(200, session()),
      'GET /api/v1/platform/tenants': () => json(200, [tenant]),
    });
    renderApp('/admin/tenants');
    const row = (await screen.findByText('Go Electric Kadıköy')).closest('li');
    expect(row).not.toBeNull();
    const scope = within(row as HTMLElement);
    expect(scope.getByText(`${tr.admin.tenants.locations}: 2`)).toBeInTheDocument();
    expect(scope.getByText(`${tr.admin.tenants.users}: 5`)).toBeInTheDocument();
  });

  async function fillProvision(u: ReturnType<typeof userEvent.setup>) {
    await u.type(await screen.findByLabelText(tr.admin.provision.name), 'Yeni Servis');
    await u.type(screen.getByLabelText(tr.admin.provision.locationName), 'Merkez');
    await u.type(screen.getByLabelText(tr.admin.provision.adminLogin), 'yonetici');
    await u.type(screen.getByLabelText(tr.admin.provision.adminName), 'Yönetici Kişi');
    await u.click(screen.getByRole('button', { name: tr.admin.provision.submit }));
  }

  it('provision success shows temporary password once and clears it on navigation', async () => {
    const mock = stubApi({
      [REFRESH]: () => json(200, session()),
      'GET /api/v1/platform/tenants': () => json(200, [tenant]),
      'POST /api/v1/platform/tenants': () =>
        json(201, { tenant, adminLoginName: 'yonetici', temporaryPassword: 'Tmp-Pass-9999' }),
    });
    renderApp('/admin/provision');
    const u = userEvent.setup();
    await fillProvision(u);
    expect(await screen.findByText('Tmp-Pass-9999')).toBeInTheDocument();
    expect(screen.getByText(tr.admin.provision.done.once)).toBeInTheDocument();
    expect(bodiesOf(mock, 'POST /api/v1/platform/tenants')).toEqual([
      {
        name: 'Yeni Servis',
        defaultLocale: 'tr',
        location: { name: 'Merkez', timeZone: 'Europe/Istanbul' },
        admin: { loginName: 'yonetici', displayName: 'Yönetici Kişi' },
      },
    ]);
    await u.click(screen.getByRole('link', { name: tr.admin.nav.tenants }));
    await screen.findByText('Go Electric Kadıköy');
    await u.click(screen.getByRole('link', { name: tr.admin.nav.provision }));
    await screen.findByLabelText(tr.admin.provision.name);
    expect(document.body.textContent).not.toContain('Tmp-Pass-9999');
  });

  it('login_taken error shown on admin login field', async () => {
    stubApi({
      [REFRESH]: () => json(200, session()),
      'POST /api/v1/platform/tenants': () => json(409, { code: 'login_taken' }),
    });
    renderApp('/admin/provision');
    await fillProvision(userEvent.setup());
    const field = await screen.findByLabelText(tr.admin.provision.adminLogin);
    expect(field).toHaveAccessibleDescription(tr.admin.provision.errors.login_taken);
  });
});
