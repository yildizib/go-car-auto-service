import { resources } from '@ge/i18n';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  authResponse,
  bodyOf,
  calls,
  json,
  LOC_A,
  LOC_B,
  renderApp,
  sessionView,
  stubApi,
  TENANT_A,
  TENANT_B,
} from '../testing/render-app.js';

const tr = resources.tr.common;
const signedOut = () => json(401, { code: 'invalid_credentials' });

describe('staff sign-in flow', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends a signed-out visitor to the login page', async () => {
    stubApi({ 'POST /api/v1/auth/refresh': signedOut });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: tr.auth.signIn })).toBeInTheDocument();
  });

  it('login shows invalid credentials message on 401', async () => {
    stubApi({
      'POST /api/v1/auth/refresh': signedOut,
      'POST /api/v1/auth/login': signedOut,
    });
    renderApp('/login');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(tr.auth.loginName), 'ayse');
    await user.type(screen.getByLabelText(tr.auth.password), 'wrong-password');
    await user.click(screen.getByRole('button', { name: tr.auth.submit }));
    expect(await screen.findByRole('alert')).toHaveTextContent(tr.auth.errors.invalid_credentials);
  });

  it('shows the expired temporary password message', async () => {
    stubApi({
      'POST /api/v1/auth/refresh': signedOut,
      'POST /api/v1/auth/login': () => json(401, { code: 'temporary_password_expired' }),
    });
    renderApp('/login');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(tr.auth.loginName), 'ayse');
    await user.type(screen.getByLabelText(tr.auth.password), 'Temp1234567890ab');
    await user.click(screen.getByRole('button', { name: tr.auth.submit }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      tr.auth.errors.temporary_password_expired,
    );
  });

  it('shows required-field errors under the fields without calling the API', async () => {
    const api = stubApi({ 'POST /api/v1/auth/refresh': signedOut });
    renderApp('/login');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: tr.auth.submit }));
    expect(await screen.findAllByText(tr.auth.validation.required)).toHaveLength(2);
    expect(calls(api, 'POST /api/v1/auth/login')).toHaveLength(0);
  });

  it('temporary password login navigates to change password', async () => {
    stubApi({
      'POST /api/v1/auth/refresh': signedOut,
      'POST /api/v1/auth/login': () =>
        json(200, authResponse(sessionView({ passwordChangeRequired: true }))),
    });
    renderApp('/login');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(tr.auth.loginName), 'ayse');
    await user.type(screen.getByLabelText(tr.auth.password), 'Temp1234567890ab');
    await user.click(screen.getByRole('button', { name: tr.auth.submit }));
    expect(
      await screen.findByRole('heading', { name: tr.auth.changePassword.title }),
    ).toBeInTheDocument();
  });

  it('change password validates min length 10 and mismatch', async () => {
    const api = stubApi({
      'POST /api/v1/auth/refresh': () =>
        json(200, authResponse(sessionView({ passwordChangeRequired: true }))),
    });
    renderApp('/change-password');
    const user = userEvent.setup();
    const current = await screen.findByLabelText(tr.auth.changePassword.current);
    await user.type(current, 'Temp1234567890ab');
    await user.type(screen.getByLabelText(tr.auth.changePassword.new), 'short');
    await user.type(screen.getByLabelText(tr.auth.changePassword.confirm), 'other');
    await user.click(screen.getByRole('button', { name: tr.auth.changePassword.submit }));
    expect(
      await screen.findByText(tr.auth.validation.passwordTooShort.replace('{{count}}', '10')),
    ).toBeInTheDocument();
    expect(screen.getByText(tr.auth.validation.passwordMismatch)).toBeInTheDocument();
    expect(calls(api, 'POST /api/v1/auth/password')).toHaveLength(0);
  });

  it('change password saves a valid new password and continues into the app', async () => {
    const api = stubApi({
      'POST /api/v1/auth/refresh': () =>
        json(200, authResponse(sessionView({ passwordChangeRequired: true }))),
      'POST /api/v1/auth/password': () => json(200, authResponse(sessionView(), 'access-2')),
    });
    renderApp('/change-password');
    const user = userEvent.setup();
    await user.type(
      await screen.findByLabelText(tr.auth.changePassword.current),
      'Temp1234567890ab',
    );
    await user.type(screen.getByLabelText(tr.auth.changePassword.new), 'a-brand-new-pass');
    await user.type(screen.getByLabelText(tr.auth.changePassword.confirm), 'a-brand-new-pass');
    await user.click(screen.getByRole('button', { name: tr.auth.changePassword.submit }));
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: tr.auth.changePassword.title })).toBeNull(),
    );
    expect(calls(api, 'POST /api/v1/auth/password')).toHaveLength(1);
  });

  it('two memberships shows tenant picker; picking calls /auth/session/tenant', async () => {
    const memberships = [
      {
        membershipId: '66666666-6666-4666-8666-666666666666',
        tenantId: TENANT_A,
        tenantName: 'Go Electric',
        displayName: 'Ayşe',
      },
      {
        membershipId: '77777777-7777-4777-8777-777777777777',
        tenantId: TENANT_B,
        tenantName: 'Volt Servis',
        displayName: 'Ayşe',
      },
    ];
    const api = stubApi({
      'POST /api/v1/auth/refresh': () =>
        json(
          200,
          authResponse(
            sessionView({ memberships, tenantId: null, activeLocation: null, locations: [] }),
          ),
        ),
      'POST /api/v1/auth/session/tenant': () =>
        json(200, authResponse(sessionView({ memberships, tenantId: TENANT_B }), 'access-2')),
    });
    renderApp('/');
    const user = userEvent.setup();
    expect(
      await screen.findByRole('heading', { name: tr.auth.selectTenant.title }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Volt Servis/ }));
    await waitFor(() => expect(calls(api, 'POST /api/v1/auth/session/tenant')).toHaveLength(1));
    expect(bodyOf(calls(api, 'POST /api/v1/auth/session/tenant')[0])).toEqual({
      tenantId: TENANT_B,
    });
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: tr.auth.selectTenant.title })).toBeNull(),
    );
  });

  it('asks for a location when several exist and none is active', async () => {
    const api = stubApi({
      'POST /api/v1/auth/refresh': () =>
        json(200, authResponse(sessionView({ activeLocation: null, locations: [LOC_A, LOC_B] }))),
      'POST /api/v1/auth/session/location': () =>
        json(
          200,
          authResponse(
            sessionView({ activeLocation: LOC_B, locations: [LOC_A, LOC_B] }),
            'access-2',
          ),
        ),
    });
    renderApp('/');
    const user = userEvent.setup();
    expect(
      await screen.findByRole('heading', { name: tr.auth.selectLocation.title }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: LOC_B.name }));
    await waitFor(() => expect(calls(api, 'POST /api/v1/auth/session/location')).toHaveLength(1));
  });

  it('logout clears token and returns to login', async () => {
    const api = stubApi({
      'POST /api/v1/auth/refresh': () => json(200, authResponse(sessionView())),
      'POST /api/v1/auth/logout': () => new Response(null, { status: 204 }),
    });
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    renderApp('/');
    const user = userEvent.setup();
    const header = await screen.findByRole('banner');
    expect(
      within(header).getByText(tr.auth.signedInAs.replace('{{name}}', 'ayse')),
    ).toBeInTheDocument();
    await user.click(within(header).getByRole('button', { name: tr.auth.logout }));
    expect(await screen.findByRole('heading', { name: tr.auth.signIn })).toBeInTheDocument();
    expect(calls(api, 'POST /api/v1/auth/logout')).toHaveLength(1);
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it('refreshes once on startup', async () => {
    const api = stubApi({ 'POST /api/v1/auth/refresh': signedOut });
    renderApp('/login');
    await screen.findByRole('heading', { name: tr.auth.signIn });
    expect(calls(api, 'POST /api/v1/auth/refresh')).toHaveLength(1);
  });
});
