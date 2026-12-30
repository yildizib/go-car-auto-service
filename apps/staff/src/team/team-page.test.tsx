import { resources } from '@ge/i18n';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bodyOf, calls, json, LOC_A, LOC_B, renderApp, stubApi } from '../testing/render-app.js';
import {
  adminRole,
  advisorRole,
  ALL_MANAGE,
  location,
  MEMBERSHIP_1,
  refreshWith,
  user,
} from './fixtures.js';

const tr = resources.tr.common;

function baseApi(
  extra: Record<string, (body: unknown) => Response> = {},
  permissions = ALL_MANAGE,
) {
  return stubApi({
    'POST /api/v1/auth/refresh': refreshWith(permissions),
    'GET /api/v1/tenant/users': () => json(200, [user()]),
    'GET /api/v1/tenant/roles': () => json(200, [adminRole, advisorRole]),
    'GET /api/v1/tenant/locations': () => json(200, [location(LOC_A), location(LOC_B)]),
    ...extra,
  });
}

describe('team administration', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('users tab lists users and creating one shows the temporary password once', async () => {
    const mock = baseApi({
      'POST /api/v1/tenant/users': () =>
        json(201, { user: user({ membershipId: 'x' }), temporaryPassword: 'Tmp-Pass-123' }),
    });
    renderApp('/team');
    expect(await screen.findByText('Ayşe Usta')).toBeInTheDocument();
    const u = userEvent.setup();
    await u.click(screen.getByRole('button', { name: tr.team.users.add }));
    await u.type(screen.getByLabelText(tr.team.users.loginName), 'mehmet');
    await u.type(screen.getByLabelText(tr.team.users.displayName), 'Mehmet');
    await u.click(screen.getByRole('checkbox', { name: 'Danışman' }));
    await u.click(screen.getByRole('checkbox', { name: 'Ataşehir' }));
    await u.click(screen.getByRole('button', { name: tr.team.save }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Tmp-Pass-123')).toBeInTheDocument();
    expect(within(dialog).getByText(tr.team.tempPassword.once)).toBeInTheDocument();
    expect(bodyOf(calls(mock, 'POST /api/v1/tenant/users')[0])).toEqual({
      loginName: 'mehmet',
      displayName: 'Mehmet',
      roleIds: [advisorRole.id],
      locationIds: [LOC_B.id],
    });
  });

  it('closing the dialog removes the password from the DOM and query cache', async () => {
    baseApi({
      'POST /api/v1/tenant/users': () =>
        json(201, { user: user({ membershipId: 'x' }), temporaryPassword: 'Tmp-Pass-123' }),
    });
    renderApp('/team');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: tr.team.users.add }));
    await u.type(screen.getByLabelText(tr.team.users.loginName), 'mehmet');
    await u.type(screen.getByLabelText(tr.team.users.displayName), 'Mehmet');
    await u.click(screen.getByRole('button', { name: tr.team.save }));
    await screen.findByText('Tmp-Pass-123');
    await u.click(screen.getByRole('button', { name: tr.team.tempPassword.close }));
    await waitFor(() => expect(screen.queryByText('Tmp-Pass-123')).not.toBeInTheDocument());
    expect(document.body.textContent).not.toContain('Tmp-Pass-123');
  });

  it('last_admin error is shown on deactivate', async () => {
    baseApi({
      [`PATCH /api/v1/tenant/users/${MEMBERSHIP_1}`]: () => json(409, { code: 'last_admin' }),
    });
    renderApp('/team');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: tr.team.users.deactivate }));
    expect(await screen.findByRole('alert')).toHaveTextContent(tr.team.errors.last_admin);
  });

  it('protected role checkboxes are disabled', async () => {
    baseApi();
    renderApp('/team');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('tab', { name: tr.team.tabs.roles }));
    await u.click(await screen.findByRole('button', { name: `${tr.team.edit} Tenant Admin` }));
    expect(screen.getByText(tr.team.roles.protected)).toBeInTheDocument();
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes.length).toBeGreaterThan(10);
    for (const box of boxes) expect(box).toBeDisabled();
  });

  it('version_conflict shows reload message', async () => {
    baseApi({
      [`PATCH /api/v1/tenant/users/${MEMBERSHIP_1}`]: () => json(409, { code: 'version_conflict' }),
    });
    renderApp('/team');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: `${tr.team.edit} Ayşe Usta` }));
    await u.clear(screen.getByLabelText(tr.team.users.displayName));
    await u.type(screen.getByLabelText(tr.team.users.displayName), 'Ayşe K.');
    await u.click(screen.getByRole('button', { name: tr.team.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent(tr.team.errors.version_conflict);
  });

  it('tabs hidden without permission', async () => {
    baseApi({}, ['role.manage']);
    renderApp('/team');
    expect(await screen.findByRole('tab', { name: tr.team.tabs.roles })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: tr.team.tabs.users })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: tr.team.tabs.locations })).not.toBeInTheDocument();
  });

  it('location form rejects empty name and lists IANA zones', async () => {
    const mock = baseApi();
    renderApp('/team');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('tab', { name: tr.team.tabs.locations }));
    await u.click(await screen.findByRole('button', { name: tr.team.locations.add }));
    const zone = screen.getByLabelText(tr.team.locations.timeZone);
    expect(within(zone).getByRole('option', { name: 'Europe/Istanbul' })).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: tr.team.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent(tr.team.errors.nameRequired);
    expect(calls(mock, 'POST /api/v1/tenant/locations')).toHaveLength(0);
  });

  it('shell links to the team page only with an administration permission', async () => {
    baseApi({}, ['customer.read']);
    const first = renderApp('/');
    await screen.findByRole('heading', { name: tr.frontDesk.home.title });
    expect(screen.queryByRole('link', { name: tr.team.nav })).not.toBeInTheDocument();
    first.unmount();
    baseApi({}, ['location.manage']);
    renderApp('/');
    expect(await screen.findByRole('link', { name: tr.team.nav })).toHaveAttribute('href', '/team');
  });
});
