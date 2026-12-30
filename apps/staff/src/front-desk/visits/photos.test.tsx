import { resources } from '@ge/i18n';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refreshWith } from '../../team/fixtures.js';
import { calls, json, LOC_A, renderApp, stubApi } from '../../testing/render-app.js';

const tr = resources.tr.common.photos;
const VISIT_ID = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const OP_ID = 'cccccccc-3333-4333-8333-cccccccccccc';
const GONE_OP = 'cccccccc-3333-4333-8333-cccccccc0002';
const LINK_1 = 'aaaaaaaa-7777-4777-8777-aaaaaaaa0001';
const LINK_2 = 'aaaaaaaa-7777-4777-8777-aaaaaaaa0002';

const KEYS = ['visit.read', 'history.read', 'media.add', 'media.void_open'];

const visit = (status = 'open') => ({
  visit: {
    id: VISIT_ID,
    locationId: LOC_A.id,
    customerId: '77777777-7777-4777-8777-777777777777',
    vehicleId: '99999999-9999-4999-8999-999999999999',
    appointmentId: null,
    status,
    customerName: 'Ayşe Yılmaz',
    plate: '34 ABC 123',
    odometerKm: 32000,
    odometerUnavailableReason: null,
    openedAt: '2026-12-30T09:00:00.000Z',
    version: 1,
  },
  handovers: [],
  timeline: [],
});
const operation = (id: string, title: string, voidedAt: string | null = null) => ({
  id,
  visitId: VISIT_ID,
  kind: 'free',
  templateRevisionId: null,
  title,
  titles: null,
  note: 'x',
  createdBy: 'Ayşe Usta',
  createdAt: '2026-12-30T09:05:00.000Z',
  voidedAt,
  version: 1,
  items: [],
  parts: [],
});
const media = (id: string, operationId: string | null) => ({
  id,
  visitId: VISIT_ID,
  operationId,
  purpose: operationId ? 'operation' : 'intake',
  mimeType: 'image/jpeg',
  sizeBytes: 1000,
  addedBy: 'Ayşe Usta',
  createdAt: '2026-12-30T09:10:00.000Z',
  voidedAt: null,
});

const MEDIA = `/api/v1/visits/${VISIT_ID}/media`;
const png = (name = 'a.png', type = 'image/png') =>
  new File([new Uint8Array([137, 80, 78, 71])], name, { type });

function api(
  extra: Record<string, (body: unknown) => Response> = {},
  opts: { permissions?: string[]; status?: string; list?: unknown[] } = {},
) {
  let list = opts.list ?? [];
  return stubApi({
    'POST /api/v1/auth/refresh': refreshWith(opts.permissions ?? KEYS),
    [`GET /api/v1/visits/${VISIT_ID}`]: () => json(200, visit(opts.status)),
    [`GET /api/v1/visits/${VISIT_ID}/operations`]: () =>
      json(200, {
        operations: [
          operation(OP_ID, 'Lastik balans'),
          operation(GONE_OP, 'İptal iş', '2026-12-30T09:30:00.000Z'),
        ],
      }),
    [`GET ${MEDIA}`]: () => json(200, { media: list }),
    [`GET /api/v1/media/${LINK_1}/content`]: () => new Response(new Blob(['x']), { status: 200 }),
    [`GET /api/v1/media/${LINK_2}/content`]: () => new Response(new Blob(['y']), { status: 200 }),
    [`POST ${MEDIA}`]: () => {
      list = [media(LINK_1, null)];
      return json(201, media(LINK_1, null));
    },
    ...extra,
  });
}

async function openTab() {
  const u = userEvent.setup({ applyAccept: false });
  renderApp(`/visits/${VISIT_ID}`);
  await u.click(
    await screen.findByRole('tab', { name: resources.tr.common.frontDesk.visits.tabs.parts }),
  );
  return u;
}

describe('photos card', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:thumb', revokeObjectURL: () => undefined }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows the empty state', async () => {
    api();
    await openTab();
    expect(await screen.findByText(tr.empty)).toBeInTheDocument();
  });

  it('lists photos with target badge, actor, date and a thumbnail from the content route', async () => {
    const mock = api({}, { list: [media(LINK_1, null), media(LINK_2, OP_ID)] });
    await openTab();
    expect(await screen.findByText(tr.targetIntake)).toBeInTheDocument();
    const articles = screen.getAllByRole('article');
    expect(articles).toHaveLength(2);
    expect(
      within(articles[1]!).getByText(tr.targetOperation.replace('{{title}}', 'Lastik balans')),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Ayşe Usta/).length).toBeGreaterThan(0);
    const images = await screen.findAllByRole('img');
    expect(images[0]).toHaveAttribute('src', 'blob:thumb');
    expect(calls(mock, `GET /api/v1/media/${LINK_1}/content`)).toHaveLength(1);
  });

  it('offers intake and live operations as targets, a camera file input and disables submit until a file is chosen', async () => {
    api();
    const u = await openTab();
    const select = await screen.findByLabelText(tr.attachTo);
    const options = within(select)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(options).toEqual([
      tr.attachIntake,
      tr.attachOperation.replace('{{title}}', 'Lastik balans'),
    ]);
    const input = screen.getByLabelText(tr.file);
    expect(input).toHaveAttribute('accept', 'image/*');
    expect(input).toHaveAttribute('capture', 'environment');
    const submit = screen.getByRole('button', { name: tr.add });
    expect(submit).toBeDisabled();
    await u.upload(input, png());
    expect(await screen.findByAltText(tr.previewAlt)).toBeInTheDocument();
    expect(submit).toBeEnabled();
  });

  it('rejects a non-image and an over-limit file without any request', async () => {
    const mock = api();
    const u = await openTab();
    const input = await screen.findByLabelText(tr.file);
    await u.upload(input, new File(['hi'], 'a.txt', { type: 'text/plain' }));
    expect(await screen.findByText(tr.errors.not_an_image)).toBeInTheDocument();
    const big = png('big.png');
    Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 });
    await u.upload(input, big);
    expect(await screen.findByText(tr.errors.file_too_large)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: tr.add })).toBeDisabled();
    expect(calls(mock, `POST ${MEDIA}`)).toHaveLength(0);
  });

  it('uploads the file with the chosen operation, refreshes the list and confirms', async () => {
    const mock = api();
    const u = await openTab();
    await u.selectOptions(await screen.findByLabelText(tr.attachTo), OP_ID);
    await u.upload(screen.getByLabelText(tr.file), png());
    await u.click(screen.getByRole('button', { name: tr.add }));
    await waitFor(() => expect(calls(mock, `POST ${MEDIA}`)).toHaveLength(1));
    const form = calls(mock, `POST ${MEDIA}`)[0]![1]!.body as FormData;
    expect(form.get('operationId')).toBe(OP_ID);
    expect((form.get('file') as File).name).toBe('a.png');
    expect(await screen.findByText(tr.added)).toBeInTheDocument();
    await waitFor(() => expect(calls(mock, `GET ${MEDIA}`).length).toBeGreaterThan(1));
    expect(await screen.findByText(tr.targetIntake)).toBeInTheDocument();
  });

  it('refreshes the visit detail after an upload so the timeline shows the media event', async () => {
    const mock = api();
    const u = await openTab();
    const before = calls(mock, `GET /api/v1/visits/${VISIT_ID}`).length;
    await u.upload(await screen.findByLabelText(tr.file), png());
    await u.click(screen.getByRole('button', { name: tr.add }));
    await waitFor(() =>
      expect(calls(mock, `GET /api/v1/visits/${VISIT_ID}`).length).toBeGreaterThan(before),
    );
  });

  it.each([
    [413, 'file_too_large'],
    [415, 'unsupported_media_type'],
    [409, 'media_limit_reached'],
  ])('maps a %i answer to a localized message', async (status, code) => {
    api({ [`POST ${MEDIA}`]: () => json(status, { code }) });
    const u = await openTab();
    await u.upload(await screen.findByLabelText(tr.file), png());
    await u.click(screen.getByRole('button', { name: tr.add }));
    expect(await screen.findByText(tr.errors[code as 'file_too_large'])).toBeInTheDocument();
  });

  it('voiding asks for a reason, sends it and removes the item', async () => {
    let list = [media(LINK_1, null)];
    const mock = api(
      {
        [`GET ${MEDIA}`]: () => json(200, { media: list }),
        [`POST ${MEDIA}/${LINK_1}/void`]: () => {
          list = [];
          return json(200, { ...media(LINK_1, null), voidedAt: '2026-12-30T10:00:00.000Z' });
        },
      },
      { list },
    );
    const u = await openTab();
    await u.click(await screen.findByRole('button', { name: tr.void }));
    const confirm = screen.getByRole('button', { name: tr.voidConfirm });
    expect(confirm).toBeDisabled();
    await u.type(screen.getByLabelText(tr.voidReason), 'Bulanık');
    await u.click(confirm);
    await waitFor(() => expect(calls(mock, `POST ${MEDIA}/${LINK_1}/void`)).toHaveLength(1));
    expect(JSON.parse(calls(mock, `POST ${MEDIA}/${LINK_1}/void`)[0]![1]!.body as string)).toEqual({
      reason: 'Bulanık',
    });
    expect(await screen.findByText(tr.empty)).toBeInTheDocument();
  });

  it('without media.add there is no form; without media.void_open there is no void control', async () => {
    api({}, { permissions: ['visit.read', 'history.read'], list: [media(LINK_1, null)] });
    await openTab();
    expect(await screen.findByText(tr.targetIntake)).toBeInTheDocument();
    expect(screen.queryByLabelText(tr.file)).not.toBeInTheDocument();
    expect(screen.getByText(tr.noPermission)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr.void })).not.toBeInTheDocument();
  });

  it('a closed visit shows the list only, with the locked notice', async () => {
    api({}, { status: 'closed', list: [media(LINK_1, null)] });
    await openTab();
    expect(await screen.findByText(tr.targetIntake)).toBeInTheDocument();
    expect(screen.queryByLabelText(tr.file)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr.void })).not.toBeInTheDocument();
    expect(screen.getByText(tr.locked)).toBeInTheDocument();
  });

  it('has the photos strings in all three locales', () => {
    for (const locale of ['tr', 'en', 'es'] as const) {
      const photos = resources[locale].common.photos as unknown as Record<string, unknown>;
      for (const key of Object.keys(resources.tr.common.photos)) {
        expect(photos[key], `${locale} ${key}`).toBeTruthy();
      }
    }
  });
});
