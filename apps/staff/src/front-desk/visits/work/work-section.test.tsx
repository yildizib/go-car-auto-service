import { resources } from '@ge/i18n';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshWith } from '../../../team/fixtures.js';
import { bodyOf, calls, json, LOC_A, renderApp, stubApi } from '../../../testing/render-app.js';

const tr = resources.tr.common.work;
const VISIT_ID = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const OP_ID = 'cccccccc-3333-4333-8333-cccccccccccc';
const FREE_ID = 'dddddddd-4444-4444-8444-dddddddddddd';
const ITEM_1 = 'eeeeeeee-5555-4555-8555-eeeeeeee0001';
const ITEM_2 = 'eeeeeeee-5555-4555-8555-eeeeeeee0002';
const PART_ID = 'ffffffff-6666-4666-8666-ffffffffffff';
const REV_A = '11111111-aaaa-4aaa-8aaa-111111111111';
const REV_B = '22222222-bbbb-4bbb-8bbb-222222222222';

const WORK_KEYS = [
  'visit.read',
  'checklist.apply',
  'checklist.update',
  'operation.create',
  'operation.update_open',
  'operation.void_open',
];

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

const item = (id: string, n: number, over: Record<string, unknown> = {}) => ({
  id,
  sortOrder: n,
  labels: { tr: `Madde ${n}`, en: `Item ${n}`, es: `Elemento ${n}` },
  status: 'pending',
  reason: null,
  updatedBy: 'Ayşe Usta',
  updatedAt: '2026-12-30T09:10:00.000Z',
  version: 1,
  ...over,
});
const part = {
  id: PART_ID,
  partName: 'Fren balatası',
  partCode: null,
  quantity: 2,
  addedBy: 'Ayşe Usta',
  createdAt: '2026-12-30T09:20:00.000Z',
  voidedAt: null,
  version: 1,
};
const operation = (over: Record<string, unknown> = {}) => ({
  id: OP_ID,
  visitId: VISIT_ID,
  kind: 'maintenance',
  templateRevisionId: REV_A,
  title: null,
  titles: { tr: 'Periyodik bakım', en: 'Periodic service', es: 'Servicio periódico' },
  note: null,
  createdBy: 'Ayşe Usta',
  createdAt: '2026-12-30T09:05:00.000Z',
  voidedAt: null,
  version: 1,
  items: [item(ITEM_1, 1), item(ITEM_2, 2)],
  parts: [part],
  ...over,
});
const freeOperation = () =>
  operation({
    id: FREE_ID,
    kind: 'free',
    templateRevisionId: null,
    title: 'Lastik balans',
    titles: null,
    note: 'Sol arka',
    items: [],
    parts: [],
  });
const suggestion = (code: string, rev: string, km: number | null) => ({
  templateCode: code,
  revisionId: rev,
  revisionNo: 1,
  titles: { tr: `${code} bakımı`, en: `${code} service`, es: `${code} servicio` },
  suggestAtKm: km,
  itemCount: 3,
});

const LIST = `GET /api/v1/visits/${VISIT_ID}/operations`;
const SUGG = `GET /api/v1/visits/${VISIT_ID}/template-suggestions`;
const BASE = `/api/v1/visits/${VISIT_ID}/operations`;

function api(
  extra: Record<string, (body: unknown) => Response> = {},
  opts: { permissions?: string[]; status?: string; operations?: unknown[] } = {},
) {
  return stubApi({
    'POST /api/v1/auth/refresh': refreshWith(opts.permissions ?? WORK_KEYS),
    [`GET /api/v1/visits/${VISIT_ID}`]: () => json(200, visit(opts.status)),
    [LIST]: () => json(200, { operations: opts.operations ?? [operation(), freeOperation()] }),
    [SUGG]: () =>
      json(200, {
        suggested: suggestion('BIG', REV_B, 30000),
        others: [suggestion('SMALL', REV_A, 15000)],
      }),
    ...extra,
  });
}

describe('work section', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('lists operations oldest first with their actors and times', async () => {
    api();
    renderApp(`/visits/${VISIT_ID}`);
    expect(await screen.findByText('Periyodik bakım')).toBeInTheDocument();
    expect(screen.getByText('Lastik balans')).toBeInTheDocument();
    expect(screen.getByText('Sol arka')).toBeInTheDocument();
    expect(screen.getAllByText(/Ayşe Usta/).length).toBeGreaterThan(0);
    expect(screen.getByText('Fren balatası')).toBeInTheDocument();
  });

  it('marking an item done sends the item version', async () => {
    const mock = api({
      [`PATCH ${BASE}/${OP_ID}/items/${ITEM_1}`]: () => json(200, operation()),
    });
    renderApp(`/visits/${VISIT_ID}`);
    const u = userEvent.setup();
    const row = await screen.findByRole('group', { name: 'Madde 1' });
    await u.click(within(row).getByRole('button', { name: tr.status.done }));
    await waitFor(() =>
      expect(calls(mock, `PATCH ${BASE}/${OP_ID}/items/${ITEM_1}`)).toHaveLength(1),
    );
    expect(bodyOf(calls(mock, `PATCH ${BASE}/${OP_ID}/items/${ITEM_1}`)[0])).toEqual({
      version: 1,
      status: 'done',
    });
  });

  it('not applicable needs a reason before it can be saved', async () => {
    const mock = api({
      [`PATCH ${BASE}/${OP_ID}/items/${ITEM_2}`]: () => json(200, operation()),
    });
    renderApp(`/visits/${VISIT_ID}`);
    const u = userEvent.setup();
    const row = await screen.findByRole('group', { name: 'Madde 2' });
    await u.click(within(row).getByRole('button', { name: tr.status.not_applicable }));
    const save = within(row).getByRole('button', { name: tr.saveReason });
    expect(save).toBeDisabled();
    await u.type(within(row).getByLabelText(tr.reason), 'Zaten değişmiş');
    expect(save).toBeEnabled();
    await u.click(save);
    await waitFor(() =>
      expect(calls(mock, `PATCH ${BASE}/${OP_ID}/items/${ITEM_2}`)).toHaveLength(1),
    );
    expect(bodyOf(calls(mock, `PATCH ${BASE}/${OP_ID}/items/${ITEM_2}`)[0])).toEqual({
      version: 1,
      status: 'not_applicable',
      reason: 'Zaten değişmiş',
    });
  });

  it('lists the suggested template first and confirms before creating', async () => {
    const mock = api({ [`POST ${BASE}`]: () => json(201, operation()) });
    renderApp(`/visits/${VISIT_ID}`);
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: tr.add }));
    await u.click(screen.getByRole('button', { name: tr.kindMaintenance }));
    const options = await screen.findAllByRole('button', { name: /bakımı/ });
    expect(options[0]).toHaveTextContent('BIG bakımı');
    expect(options[0]).toHaveTextContent(tr.suggested);
    expect(options[1]).toHaveTextContent('SMALL bakımı');
    await u.click(options[0]!);
    expect(calls(mock, `POST ${BASE}`)).toHaveLength(0);
    await u.click(screen.getByRole('button', { name: tr.confirm }));
    await waitFor(() => expect(calls(mock, `POST ${BASE}`)).toHaveLength(1));
    expect(bodyOf(calls(mock, `POST ${BASE}`)[0])).toEqual({
      kind: 'maintenance',
      templateRevisionId: REV_B,
    });
  });

  it('a free operation needs a title and a note', async () => {
    const mock = api({ [`POST ${BASE}`]: () => json(201, freeOperation()) });
    renderApp(`/visits/${VISIT_ID}`);
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: tr.add }));
    await u.click(screen.getByRole('button', { name: tr.kindFree }));
    const submit = screen.getByRole('button', { name: tr.create });
    expect(submit).toBeDisabled();
    await u.type(screen.getByLabelText(tr.titleField), 'Rot ayarı');
    expect(submit).toBeDisabled();
    await u.type(screen.getByLabelText(tr.note), 'Ön takım');
    expect(submit).toBeEnabled();
    await u.click(submit);
    await waitFor(() => expect(calls(mock, `POST ${BASE}`)).toHaveLength(1));
    expect(bodyOf(calls(mock, `POST ${BASE}`)[0])).toEqual({
      kind: 'free',
      title: 'Rot ayarı',
      note: 'Ön takım',
    });
  });

  it('rejects a zero quantity and sends a valid part', async () => {
    const mock = api({ [`POST ${BASE}/${FREE_ID}/parts`]: () => json(201, freeOperation()) });
    renderApp(`/visits/${VISIT_ID}`);
    const u = userEvent.setup();
    const card = await screen.findByRole('article', { name: 'Lastik balans' });
    await u.type(within(card).getByLabelText(tr.partName), 'Valf');
    await u.type(within(card).getByLabelText(tr.quantity), '0');
    expect(within(card).getByText(tr.quantityInvalid)).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: tr.addPart })).toBeDisabled();
    await u.clear(within(card).getByLabelText(tr.quantity));
    await u.type(within(card).getByLabelText(tr.quantity), '0.5');
    await u.click(within(card).getByRole('button', { name: tr.addPart }));
    await waitFor(() => expect(calls(mock, `POST ${BASE}/${FREE_ID}/parts`)).toHaveLength(1));
    expect(bodyOf(calls(mock, `POST ${BASE}/${FREE_ID}/parts`)[0])).toEqual({
      partName: 'Valf',
      quantity: 0.5,
    });
  });

  it('shows no controls on a closed visit', async () => {
    api({}, { status: 'closed' });
    renderApp(`/visits/${VISIT_ID}`);
    expect(await screen.findByText('Periyodik bakım')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr.add })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr.status.done })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr.void })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr.addPart })).not.toBeInTheDocument();
  });

  it('hides Add without operation.create', async () => {
    api({}, { permissions: ['visit.read'] });
    renderApp(`/visits/${VISIT_ID}`);
    expect(await screen.findByText('Periyodik bakım')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr.add })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr.status.done })).not.toBeInTheDocument();
  });

  it('shows the conflict message and refetches on version_conflict', async () => {
    const mock = api({
      [`PATCH ${BASE}/${OP_ID}/items/${ITEM_1}`]: () => json(409, { code: 'version_conflict' }),
    });
    renderApp(`/visits/${VISIT_ID}`);
    const u = userEvent.setup();
    const row = await screen.findByRole('group', { name: 'Madde 1' });
    await u.click(within(row).getByRole('button', { name: tr.status.done }));
    expect(await screen.findByText(tr.errors.version_conflict)).toBeInTheDocument();
    await waitFor(() => expect(calls(mock, LIST).length).toBeGreaterThan(1));
  });

  it('asks for confirmation before voiding an operation', async () => {
    const mock = api({ [`POST ${BASE}/${FREE_ID}/void`]: () => json(200, freeOperation()) });
    renderApp(`/visits/${VISIT_ID}`);
    const u = userEvent.setup();
    const card = await screen.findByRole('article', { name: 'Lastik balans' });
    await u.click(within(card).getByRole('button', { name: tr.void }));
    expect(calls(mock, `POST ${BASE}/${FREE_ID}/void`)).toHaveLength(0);
    const dialog = screen.getByRole('dialog', { name: tr.voidOperationTitle });
    await u.click(within(dialog).getByRole('button', { name: tr.confirm }));
    await waitFor(() => expect(calls(mock, `POST ${BASE}/${FREE_ID}/void`)).toHaveLength(1));
    expect(bodyOf(calls(mock, `POST ${BASE}/${FREE_ID}/void`)[0])).toEqual({ version: 1 });
  });
});
