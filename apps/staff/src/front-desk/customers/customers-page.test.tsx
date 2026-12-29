import { resources } from '@ge/i18n';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshWith } from '../../team/fixtures.js';
import { bodyOf, calls, json, renderApp, stubApi } from '../../testing/render-app.js';

const tr = resources.tr.common.frontDesk;

const CUSTOMER_ID = '77777777-7777-4777-8777-777777777777';
const searchHit = (overrides: Record<string, unknown> = {}) => ({
  id: CUSTOMER_ID,
  kind: 'person',
  displayName: 'Ayşe Yılmaz',
  status: 'active',
  primaryPhone: '+905551112233',
  plates: ['34 ABC 123'],
  ...overrides,
});
const customerView = (overrides: Record<string, unknown> = {}) => ({
  id: CUSTOMER_ID,
  kind: 'person',
  displayName: 'Yeni Müşteri',
  status: 'active',
  contacts: [],
  version: 1,
  ...overrides,
});
const READ = ['customer.read', 'customer.create', 'vehicle.create', 'history.read'];

function api(extra: Record<string, (body: unknown) => Response> = {}, permissions = READ) {
  return stubApi({
    'POST /api/v1/auth/refresh': refreshWith(permissions),
    'GET /api/v1/customers': () => json(200, [searchHit()]),
    'GET /api/v1/vehicles': () => json(200, []),
    ...extra,
  });
}

describe('customers and vehicles screens', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('lists search hits with their plates', async () => {
    api();
    renderApp('/customers');
    expect(await screen.findByText('Ayşe Yılmaz')).toBeInTheDocument();
    expect(screen.getByText(/34 ABC 123/)).toBeInTheDocument();
  });

  it('creating a customer shows duplicate hints and never blocks', async () => {
    const mock = api({
      'POST /api/v1/customers': () =>
        json(201, {
          customer: customerView(),
          duplicates: [searchHit({ id: '88888888-8888-4888-8888-888888888888' })],
        }),
    });
    renderApp('/customers');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: tr.customers.add }));
    await u.type(screen.getByLabelText(tr.customers.displayName), 'Yeni Müşteri');
    await u.click(screen.getByRole('button', { name: tr.common.save }));
    const hints = await screen.findByRole('status', { name: tr.customers.duplicates.title });
    expect(within(hints).getByText('Ayşe Yılmaz')).toBeInTheDocument();
    expect(screen.getByText(/Yeni Müşteri oluşturuldu/)).toBeInTheDocument();
    expect(bodyOf(calls(mock, 'POST /api/v1/customers')[0])).toEqual({
      kind: 'person',
      displayName: 'Yeni Müşteri',
      contacts: [],
    });
  });

  it('an organization needs a primary contact before anything is sent', async () => {
    const mock = api();
    renderApp('/customers');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: tr.customers.add }));
    await u.click(screen.getByRole('radio', { name: tr.customers.kind.organization }));
    await u.type(screen.getByLabelText(tr.customers.displayName), 'Acme Filo');
    await u.click(screen.getByRole('button', { name: tr.common.save }));
    expect(await screen.findByText(tr.customers.errors.contactRequired)).toBeInTheDocument();
    expect(calls(mock, 'POST /api/v1/customers')).toHaveLength(0);

    await u.type(screen.getByLabelText(tr.customers.contactName), 'Mehmet');
    await u.click(screen.getByRole('button', { name: tr.common.save }));
    await waitFor(() => expect(calls(mock, 'POST /api/v1/customers')).toHaveLength(1));
    expect(bodyOf(calls(mock, 'POST /api/v1/customers')[0])).toMatchObject({
      kind: 'organization',
      contacts: [{ name: 'Mehmet', isPrimary: true }],
    });
  });

  it('a vehicle saved with a VIN warning shows it but still saves', async () => {
    const mock = api({
      [`GET /api/v1/customers/${CUSTOMER_ID}`]: () => json(200, customerView()),
      [`GET /api/v1/customers/${CUSTOMER_ID}/history`]: () =>
        json(200, { visits: [], appointments: [], timeline: [] }),
      'POST /api/v1/vehicles': () =>
        json(201, {
          id: '99999999-9999-4999-8999-999999999999',
          plate: '34 ABC 123',
          vin: 'X',
          make: null,
          model: null,
          year: null,
          status: 'active',
          currentCustomer: { id: CUSTOMER_ID, displayName: 'Yeni Müşteri' },
          vinWarning: true,
          version: 1,
        }),
    });
    renderApp(`/customers/${CUSTOMER_ID}`);
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: tr.customers.detail.vehicles }));
    await u.type(screen.getByLabelText(tr.vehicles.plate), '34 ABC 123');
    await u.type(screen.getByLabelText(tr.vehicles.vin), 'X');
    await u.click(screen.getByRole('button', { name: tr.common.save }));
    expect(await screen.findByText(tr.vehicles.vinWarning)).toBeInTheDocument();
    expect(bodyOf(calls(mock, 'POST /api/v1/vehicles')[0])).toMatchObject({
      plate: '34 ABC 123',
      customerId: CUSTOMER_ID,
    });
  });

  it('a VIN already in use shows the translated conflict', async () => {
    api({
      [`GET /api/v1/customers/${CUSTOMER_ID}`]: () => json(200, customerView()),
      [`GET /api/v1/customers/${CUSTOMER_ID}/history`]: () =>
        json(200, { visits: [], appointments: [], timeline: [] }),
      'POST /api/v1/vehicles': () => json(409, { code: 'vin_taken' }),
    });
    renderApp(`/customers/${CUSTOMER_ID}`);
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: tr.customers.detail.vehicles }));
    await u.type(screen.getByLabelText(tr.vehicles.plate), 'X 1');
    await u.click(screen.getByRole('button', { name: tr.common.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent(tr.errors.vin_taken);
  });

  it('the history card is hidden without history.read and shown with it', async () => {
    const extra = {
      [`GET /api/v1/customers/${CUSTOMER_ID}`]: () => json(200, customerView()),
      [`GET /api/v1/customers/${CUSTOMER_ID}/history`]: () =>
        json(200, {
          visits: [],
          appointments: [],
          timeline: [
            {
              id: 'e1',
              eventCode: 'visit.opened',
              eventData: {},
              actorName: 'Ayşe Usta',
              occurredAt: '2026-12-30T09:05:00.000Z',
              locationId: null,
              visitId: null,
              subjectType: 'visit',
              subjectId: 'v1',
            },
          ],
        }),
    };
    const mock = api(extra, ['customer.read']);
    renderApp(`/customers/${CUSTOMER_ID}`);
    await screen.findByText('Yeni Müşteri');
    expect(screen.queryByText(tr.customers.detail.history)).not.toBeInTheDocument();
    expect(calls(mock, `GET /api/v1/customers/${CUSTOMER_ID}/history`)).toHaveLength(0);
    vi.unstubAllGlobals();
    api(extra, ['customer.read', 'history.read']);
    renderApp(`/customers/${CUSTOMER_ID}`);
    expect(await screen.findByText(tr.events['visit.opened'])).toBeInTheDocument();
  });

  it('hides the customers link without customer.read and shows it with it', async () => {
    api({}, ['visit.read']);
    renderApp('/');
    await screen.findByRole('heading', { name: resources.tr.common.app.staffTitle });
    await waitFor(() => expect(screen.queryByRole('link', { name: tr.nav.customers })).toBeNull());
    vi.unstubAllGlobals();
    api({}, ['customer.read']);
    renderApp('/');
    expect(await screen.findByRole('link', { name: tr.nav.customers })).toBeInTheDocument();
  });
});
