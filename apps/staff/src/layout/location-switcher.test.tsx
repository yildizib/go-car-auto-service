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
} from '../testing/render-app.js';

const tr = resources.tr.common;

describe('location switcher', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('lists only session locations and switches', async () => {
    const both = [LOC_A, LOC_B];
    const api = stubApi({
      'POST /api/v1/auth/refresh': () => json(200, authResponse(sessionView({ locations: both }))),
      'POST /api/v1/auth/session/location': () =>
        json(
          200,
          authResponse(sessionView({ locations: both, activeLocation: LOC_B }), 'access-2'),
        ),
    });
    renderApp('/');
    const user = userEvent.setup();
    const select = await within(await screen.findByRole('banner')).findByRole('combobox', {
      name: tr.location.label,
    });
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual([LOC_A.name, LOC_B.name]);
    await user.selectOptions(select, LOC_B.id);
    await waitFor(() => expect(calls(api, 'POST /api/v1/auth/session/location')).toHaveLength(1));
    expect(bodyOf(calls(api, 'POST /api/v1/auth/session/location')[0])).toEqual({
      locationId: LOC_B.id,
    });
    await waitFor(() => expect(select).toHaveValue(LOC_B.id));
  });

  it('shows the location as plain text when the user has only one', async () => {
    stubApi({ 'POST /api/v1/auth/refresh': () => json(200, authResponse(sessionView())) });
    renderApp('/');
    const header = await screen.findByRole('banner');
    expect(await within(header).findByText(LOC_A.name)).toBeInTheDocument();
    expect(within(header).queryByRole('combobox', { name: tr.location.label })).toBeNull();
  });
});
