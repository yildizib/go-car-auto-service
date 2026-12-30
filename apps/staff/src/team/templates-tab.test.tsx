import { resources } from '@ge/i18n';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bodyOf, calls, json, renderApp, stubApi } from '../testing/render-app.js';
import {
  listEntry,
  refreshWith,
  REVISION_URL,
  revision,
  TEMPLATE_URL,
  templateView,
} from './fixtures.js';

const tr = resources.tr.common;
const LIST = 'GET /api/v1/templates?status=active';

function api(
  extra: Record<string, (body: unknown) => Response> = {},
  permissions = ['template.manage'],
) {
  return stubApi({
    'POST /api/v1/auth/refresh': refreshWith(permissions),
    [LIST]: () => json(200, [listEntry()]),
    [`GET ${TEMPLATE_URL}`]: () => json(200, templateView()),
    ...extra,
  });
}

describe('templates tab', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is offered to template.manage, which alone shows the Team link', async () => {
    api();
    renderApp('/team');
    expect(await screen.findByRole('tab', { name: tr.team.tabs.templates })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: tr.team.nav })).toBeInTheDocument();
  });

  it('is hidden without template.manage', async () => {
    api({}, ['user.manage']);
    renderApp('/team');
    await screen.findByRole('tab', { name: tr.team.tabs.users });
    expect(screen.queryByRole('tab', { name: tr.team.tabs.templates })).not.toBeInTheDocument();
  });

  it('creating a template submits the three-language content', async () => {
    const mock = api({
      'POST /api/v1/templates': () => json(201, templateView()),
    });
    renderApp('/team');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: tr.templates.add }));
    await u.type(screen.getByLabelText(tr.templates.code), 'BRAKES');
    await u.type(screen.getByLabelText(tr.templates.titleTr), 'Fren');
    await u.type(screen.getByLabelText(tr.templates.titleEn), 'Brakes');
    await u.type(screen.getByLabelText(tr.templates.titleEs), 'Frenos');
    await u.click(screen.getByRole('button', { name: tr.templates.addItem }));
    const label = (lang: string) => `Madde 1 (${lang})`;
    await u.type(screen.getByLabelText(label('TR')), 'Balata');
    await u.type(screen.getByLabelText(label('EN')), 'Pads');
    await u.type(screen.getByLabelText(label('ES')), 'Pastillas');
    await u.click(screen.getByRole('button', { name: tr.templates.saveDraft }));
    await waitFor(() => expect(calls(mock, 'POST /api/v1/templates')).toHaveLength(1));
    expect(bodyOf(calls(mock, 'POST /api/v1/templates')[0])).toEqual({
      code: 'BRAKES',
      content: {
        titleTr: 'Fren',
        titleEn: 'Brakes',
        titleEs: 'Frenos',
        suggestAtKm: null,
        items: [{ labelTr: 'Balata', labelEn: 'Pads', labelEs: 'Pastillas' }],
      },
    });
  });

  it('publish stays disabled until Spanish title and an item exist, then saves and publishes after confirmation', async () => {
    const incomplete = revision({ titleEs: '', items: [] });
    const mock = api({
      [`GET ${TEMPLATE_URL}`]: () => json(200, templateView({ revisions: [incomplete] })),
      [`PATCH ${REVISION_URL}`]: () => json(200, revision({ version: 3 })),
      [`POST ${REVISION_URL}/publish`]: () =>
        json(200, revision({ version: 4, publishedAt: '2027-01-01T00:00:00.000Z' })),
    });
    renderApp('/team');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: `${tr.templates.open} PERIODIC` }));
    const publish = await screen.findByRole('button', { name: tr.templates.publish });
    expect(publish).toBeDisabled();
    await u.type(screen.getByLabelText(tr.templates.titleEs), 'Mantenimiento');
    expect(publish).toBeDisabled();
    await u.click(screen.getByRole('button', { name: tr.templates.addItem }));
    await u.type(screen.getByLabelText('Madde 1 (TR)'), 'Yağ');
    await u.type(screen.getByLabelText('Madde 1 (EN)'), 'Oil');
    await u.type(screen.getByLabelText('Madde 1 (ES)'), 'Aceite');
    expect(publish).toBeEnabled();
    await u.click(publish);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(tr.templates.confirmBody)).toBeInTheDocument();
    await u.click(within(dialog).getByRole('button', { name: tr.templates.confirm }));
    await waitFor(() => expect(calls(mock, `POST ${REVISION_URL}/publish`)).toHaveLength(1));
    expect(bodyOf(calls(mock, `PATCH ${REVISION_URL}`)[0])).toMatchObject({ version: 2 });
    expect(bodyOf(calls(mock, `POST ${REVISION_URL}/publish`)[0])).toEqual({ version: 3 });
  });

  it('a published revision has no inputs and offers a new draft', async () => {
    const published = revision({ publishedAt: '2027-01-01T00:00:00.000Z' });
    const mock = api({
      [`GET ${TEMPLATE_URL}`]: () => json(200, templateView({ revisions: [published] })),
      [`POST ${TEMPLATE_URL}/revisions`]: () => json(201, revision({ revisionNo: 2 })),
    });
    renderApp('/team');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: `${tr.templates.open} PERIODIC` }));
    expect(await screen.findByText(tr.templates.readOnly)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: tr.templates.newDraft }));
    await waitFor(() => expect(calls(mock, `POST ${TEMPLATE_URL}/revisions`)).toHaveLength(1));
  });

  it('a version conflict shows the localized message and keeps the typed input', async () => {
    api({
      [`PATCH ${REVISION_URL}`]: () => json(409, { code: 'version_conflict' }),
    });
    renderApp('/team');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: `${tr.templates.open} PERIODIC` }));
    const title = await screen.findByLabelText(tr.templates.titleTr);
    await u.type(title, ' v2');
    await u.click(screen.getByRole('button', { name: tr.templates.saveDraft }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      tr.templates.errors.version_conflict,
    );
    expect(screen.getByLabelText(tr.templates.titleTr)).toHaveValue('Periyodik bakım v2');
  });

  it('archive and restore toggle the template', async () => {
    let current = templateView();
    const mock = api({
      [`GET ${TEMPLATE_URL}`]: () => json(200, current),
      [`POST ${TEMPLATE_URL}/archive`]: () =>
        json(200, (current = templateView({ status: 'archived' }))),
      [`POST ${TEMPLATE_URL}/restore`]: () => json(200, (current = templateView())),
    });
    renderApp('/team');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: `${tr.templates.open} PERIODIC` }));
    await u.click(await screen.findByRole('button', { name: tr.templates.archive }));
    await waitFor(() => expect(calls(mock, `POST ${TEMPLATE_URL}/archive`)).toHaveLength(1));
    expect(bodyOf(calls(mock, `POST ${TEMPLATE_URL}/archive`)[0])).toEqual({ version: 4 });
    await u.click(await screen.findByRole('button', { name: tr.templates.restore }));
    await waitFor(() => expect(calls(mock, `POST ${TEMPLATE_URL}/restore`)).toHaveLength(1));
  });
});
