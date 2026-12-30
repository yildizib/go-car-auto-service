import { resources } from '@ge/i18n';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshWith } from '../../team/fixtures.js';
import { bodyOf, calls, json, LOC_A, renderApp, stubApi } from '../../testing/render-app.js';

const tr = resources.tr.common.frontDesk;

vi.mock('./scan/downscale.js', () => ({
  downscaleToJpeg: () => Promise.resolve(new Blob([new Uint8Array([1])], { type: 'image/jpeg' })),
}));

const CUSTOMER_ID = '77777777-7777-4777-8777-777777777777';
const VEHICLE_ID = '99999999-9999-4999-8999-999999999999';
const APPOINTMENT_ID = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const VISIT_ID = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const PERMISSIONS = [
  'customer.read',
  'customer.create',
  'vehicle.read',
  'vehicle.create',
  'visit.read',
  'visit.create',
  'media.add',
];

const customer = {
  id: CUSTOMER_ID,
  kind: 'person',
  displayName: 'Ayşe Yılmaz',
  status: 'active',
  contacts: [
    { id: 'c1', name: 'Ayşe Yılmaz', phone: '+905551112233', email: null, isPrimary: true },
  ],
  version: 1,
};
const vehicle = {
  id: VEHICLE_ID,
  plate: '34 ABC 123',
  vin: null,
  make: 'Tesla',
  model: 'Model Y',
  year: 2023,
  status: 'active',
  currentCustomer: { id: CUSTOMER_ID, displayName: 'Ayşe Yılmaz' },
  vinWarning: false,
  version: 4,
};
const visitDetail = {
  visit: {
    id: VISIT_ID,
    locationId: LOC_A.id,
    customerId: CUSTOMER_ID,
    vehicleId: VEHICLE_ID,
    appointmentId: null,
    status: 'open',
    customerName: 'Ayşe Yılmaz',
    plate: '34 ABC 123',
    odometerKm: 1200,
    odometerUnavailableReason: null,
    openedAt: '2026-12-30T09:00:00.000Z',
    version: 1,
  },
  handovers: [],
  timeline: [],
};

function api(extra: Record<string, (body: unknown) => Response> = {}) {
  return stubApi({
    'POST /api/v1/auth/refresh': refreshWith(PERMISSIONS),
    [`GET /api/v1/customers/${CUSTOMER_ID}`]: () => json(200, customer),
    [`GET /api/v1/vehicles/${VEHICLE_ID}`]: () => json(200, vehicle),
    'GET /api/v1/customers': () => json(200, []),
    'GET /api/v1/vehicles': () => json(200, []),
    [`GET /api/v1/visits/${VISIT_ID}`]: () => json(200, visitDetail),
    [`GET /api/v1/visits/${VISIT_ID}/operations`]: () => json(200, { operations: [] }),
    ...extra,
  });
}

const FROM_APPOINTMENT = `/intake?appointmentId=${APPOINTMENT_ID}&customerId=${CUSTOMER_ID}&vehicleId=${VEHICLE_ID}`;

describe('intake wizard', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('starting from an appointment pre-fills the handover and sends appointmentId', async () => {
    const mock = api({ 'POST /api/v1/visits': () => json(201, visitDetail) });
    renderApp(FROM_APPOINTMENT);
    const u = userEvent.setup();
    expect(await screen.findByText(/34 ABC 123/)).toBeInTheDocument();
    expect(await screen.findByDisplayValue('Ayşe Yılmaz')).toBeInTheDocument();
    await u.type(screen.getByLabelText(tr.intake.odometerKm), '1200');
    await u.click(screen.getByRole('button', { name: tr.intake.submit }));
    await waitFor(() => expect(calls(mock, 'POST /api/v1/visits')).toHaveLength(1));
    expect(bodyOf(calls(mock, 'POST /api/v1/visits')[0])).toEqual({
      customerId: CUSTOMER_ID,
      vehicleId: VEHICLE_ID,
      appointmentId: APPOINTMENT_ID,
      odometerKm: 1200,
      dropoff: { name: 'Ayşe Yılmaz', phone: '+905551112233' },
    });
    expect(await screen.findByRole('heading', { name: /34 ABC 123/ })).toBeInTheDocument();
  });

  it('walk-in: selects a customer, then a vehicle, then the handover', async () => {
    const mock = api({
      'GET /api/v1/customers?q=Ay%C5%9Fe': () =>
        json(200, [
          {
            id: CUSTOMER_ID,
            kind: 'person',
            displayName: 'Ayşe Yılmaz',
            status: 'active',
            primaryPhone: '+905551112233',
            plates: ['34 ABC 123'],
          },
        ]),
      'GET /api/v1/vehicles?q=34': () =>
        json(200, [
          {
            id: VEHICLE_ID,
            plate: '34 ABC 123',
            make: 'Tesla',
            model: 'Model Y',
            status: 'active',
            currentCustomer: { id: CUSTOMER_ID, displayName: 'Ayşe Yılmaz' },
          },
        ]),
      'POST /api/v1/visits': () => json(201, visitDetail),
    });
    renderApp('/intake');
    const u = userEvent.setup();
    await u.type(await screen.findByLabelText(tr.customers.searchLabel), 'Ayşe');
    await u.click(await screen.findByRole('button', { name: tr.intake.select }));
    await u.type(await screen.findByLabelText(tr.customers.searchLabel), '34');
    await u.click(await screen.findByRole('button', { name: tr.intake.select }));
    await u.type(await screen.findByLabelText(tr.intake.odometerKm), '500');
    await u.click(screen.getByRole('button', { name: tr.intake.submit }));
    await waitFor(() => expect(calls(mock, 'POST /api/v1/visits')).toHaveLength(1));
    expect(bodyOf(calls(mock, 'POST /api/v1/visits')[0])).toMatchObject({
      customerId: CUSTOMER_ID,
      vehicleId: VEHICLE_ID,
      odometerKm: 500,
    });
  });

  it('needs an odometer value or an unavailable reason, never both', async () => {
    const mock = api({ 'POST /api/v1/visits': () => json(201, visitDetail) });
    renderApp(FROM_APPOINTMENT);
    const u = userEvent.setup();
    await screen.findByDisplayValue('Ayşe Yılmaz');
    await u.click(screen.getByRole('button', { name: tr.intake.submit }));
    expect(await screen.findByText(tr.intake.errors.odometerRequired)).toBeInTheDocument();
    expect(calls(mock, 'POST /api/v1/visits')).toHaveLength(0);

    await u.click(screen.getByRole('radio', { name: tr.intake.odometerUnavailable }));
    expect(screen.queryByLabelText(tr.intake.odometerKm)).not.toBeInTheDocument();
    await u.type(screen.getByLabelText(tr.intake.unavailableReason), 'Pano kapalı');
    await u.click(screen.getByRole('button', { name: tr.intake.submit }));
    await waitFor(() => expect(calls(mock, 'POST /api/v1/visits')).toHaveLength(1));
    const sent = bodyOf(calls(mock, 'POST /api/v1/visits')[0]) as Record<string, unknown>;
    expect(sent.odometerUnavailableReason).toBe('Pano kapalı');
    expect(sent).not.toHaveProperty('odometerKm');
  });

  it('customer_not_current offers changing the primary customer, then retries', async () => {
    let attempts = 0;
    const mock = api({
      'POST /api/v1/visits': () =>
        ++attempts === 1 ? json(409, { code: 'customer_not_current' }) : json(201, visitDetail),
      [`PUT /api/v1/vehicles/${VEHICLE_ID}/customer`]: () => json(200, vehicle),
    });
    renderApp(FROM_APPOINTMENT);
    const u = userEvent.setup();
    await screen.findByDisplayValue('Ayşe Yılmaz');
    await u.type(screen.getByLabelText(tr.intake.odometerKm), '10');
    await u.click(screen.getByRole('button', { name: tr.intake.submit }));
    expect(await screen.findByText(tr.errors.customer_not_current)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: tr.intake.makePrimary }));
    await waitFor(() =>
      expect(calls(mock, `PUT /api/v1/vehicles/${VEHICLE_ID}/customer`)).toHaveLength(1),
    );
    expect(bodyOf(calls(mock, `PUT /api/v1/vehicles/${VEHICLE_ID}/customer`)[0])).toEqual({
      customerId: CUSTOMER_ID,
      version: 4,
    });
    await u.click(screen.getByRole('button', { name: tr.intake.submit }));
    await waitFor(() => expect(calls(mock, 'POST /api/v1/visits')).toHaveLength(2));
  });

  it('national id is write-only and a double click sends one request', async () => {
    let release: (r: Response) => void = () => undefined;
    const mock = api({
      'POST /api/v1/visits': () => {
        throw new Error('replaced below');
      },
    });
    mock.mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (`${init?.method ?? 'GET'} ${url}` === 'POST /api/v1/visits')
        return new Promise<Response>((resolve) => (release = resolve));
      return Promise.resolve(
        url.endsWith(`/customers/${CUSTOMER_ID}`)
          ? json(200, customer)
          : url.endsWith(`/vehicles/${VEHICLE_ID}`)
            ? json(200, vehicle)
            : url.endsWith('/auth/refresh')
              ? refreshWith(PERMISSIONS)()
              : url.endsWith(`/visits/${VISIT_ID}/operations`)
                ? json(200, { operations: [] })
                : url.includes(`/visits/${VISIT_ID}`)
                  ? json(200, visitDetail)
                  : json(404, { code: 'not_found' }),
      );
    });
    renderApp(FROM_APPOINTMENT);
    const u = userEvent.setup();
    await screen.findByDisplayValue('Ayşe Yılmaz');
    const nid = screen.getByLabelText(tr.intake.nationalId);
    expect(nid).toHaveAttribute('type', 'password');
    expect(nid).toHaveAttribute('autocomplete', 'off');
    await u.type(nid, '12345678901');
    await u.type(screen.getByLabelText(tr.intake.odometerKm), '10');
    const submit = screen.getByRole('button', { name: tr.intake.submit });
    await u.dblClick(submit);
    release(json(201, visitDetail));
    await screen.findByRole('heading', { name: /34 ABC 123/ });
    const posts = calls(mock, 'POST /api/v1/visits');
    expect(posts).toHaveLength(1);
    expect(bodyOf(posts[0])).toMatchObject({ dropoff: { nationalId: '12345678901' } });
  });

  describe('scanned photos', () => {
    const LINK_ID = 'cccccccc-3333-4333-8333-cccccccccccc';
    const scan = () => json(200, { available: true, candidate: '1200', confidence: 0.95 });
    const photo = new File([new Uint8Array([9])], 'k.jpg', { type: 'image/jpeg' });

    async function scanOdometer(u: ReturnType<typeof userEvent.setup>) {
      await screen.findByDisplayValue('Ayşe Yılmaz');
      await u.upload(await screen.findByTestId('scan-file-odometer'), photo);
      await u.click(await screen.findByRole('button', { name: tr.scan.use }));
      await u.click(screen.getByRole('button', { name: tr.intake.submit }));
    }

    it('after the visit is created it uploads the held photo, then posts the captures', async () => {
      const mock = api({
        'POST /api/v1/intake/scan': scan,
        'POST /api/v1/visits': () => json(201, visitDetail),
        [`POST /api/v1/visits/${VISIT_ID}/media`]: () => json(201, { id: LINK_ID }),
        [`POST /api/v1/visits/${VISIT_ID}/intake-captures`]: () => json(201, { captures: [] }),
      });
      renderApp(FROM_APPOINTMENT);
      await scanOdometer(userEvent.setup());
      await waitFor(() =>
        expect(calls(mock, `POST /api/v1/visits/${VISIT_ID}/intake-captures`)).toHaveLength(1),
      );
      expect(calls(mock, `POST /api/v1/visits/${VISIT_ID}/media`)).toHaveLength(1);
      expect(bodyOf(calls(mock, `POST /api/v1/visits/${VISIT_ID}/intake-captures`)[0])).toEqual({
        captures: [
          {
            field: 'odometer',
            decision: 'confirmed',
            ocrCandidate: '1200',
            confirmedValue: '1200',
            mediaLinkId: LINK_ID,
          },
        ],
      });
      expect(await screen.findByRole('heading', { name: /34 ABC 123/ })).toBeInTheDocument();
    });

    it('a failed upload offers retry and keeps the visit instead of opening another', async () => {
      let uploads = 0;
      const mock = api({
        'POST /api/v1/intake/scan': scan,
        'POST /api/v1/visits': () => json(201, visitDetail),
        [`POST /api/v1/visits/${VISIT_ID}/media`]: () =>
          ++uploads === 1 ? json(500, { code: 'internal' }) : json(201, { id: LINK_ID }),
        [`POST /api/v1/visits/${VISIT_ID}/intake-captures`]: () => json(201, { captures: [] }),
      });
      renderApp(FROM_APPOINTMENT);
      const u = userEvent.setup();
      await scanOdometer(u);
      expect(await screen.findByText(tr.scan.attach.failed)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: tr.intake.submit })).not.toBeInTheDocument();
      await u.click(screen.getByRole('button', { name: tr.scan.attach.retry }));
      await waitFor(() =>
        expect(calls(mock, `POST /api/v1/visits/${VISIT_ID}/intake-captures`)).toHaveLength(1),
      );
      expect(calls(mock, 'POST /api/v1/visits')).toHaveLength(1);
      expect(uploads).toBe(2);
    });

    it('without media.add the captures are posted with no media link', async () => {
      const mock = stubApi({
        'POST /api/v1/auth/refresh': refreshWith(PERMISSIONS.filter((p) => p !== 'media.add')),
        [`GET /api/v1/customers/${CUSTOMER_ID}`]: () => json(200, customer),
        [`GET /api/v1/vehicles/${VEHICLE_ID}`]: () => json(200, vehicle),
        [`GET /api/v1/visits/${VISIT_ID}`]: () => json(200, visitDetail),
        [`GET /api/v1/visits/${VISIT_ID}/operations`]: () => json(200, { operations: [] }),
        'POST /api/v1/intake/scan': scan,
        'POST /api/v1/visits': () => json(201, visitDetail),
        [`POST /api/v1/visits/${VISIT_ID}/intake-captures`]: () => json(201, { captures: [] }),
      });
      renderApp(FROM_APPOINTMENT);
      await scanOdometer(userEvent.setup());
      await waitFor(() =>
        expect(calls(mock, `POST /api/v1/visits/${VISIT_ID}/intake-captures`)).toHaveLength(1),
      );
      expect(calls(mock, `POST /api/v1/visits/${VISIT_ID}/media`)).toHaveLength(0);
      expect(
        bodyOf(calls(mock, `POST /api/v1/visits/${VISIT_ID}/intake-captures`)[0]),
      ).toMatchObject({
        captures: [{ field: 'odometer', mediaLinkId: null }],
      });
    });
  });
});
