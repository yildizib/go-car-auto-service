import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { PW, serviceWorkClient } from '../service-work/helpers.js';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('fake-image-body'),
]);

interface Capture {
  field: 'plate' | 'vin' | 'odometer';
  decision: 'manual' | 'confirmed' | 'corrected';
  ocrCandidate: string | null;
  confirmedValue: string;
  mediaLinkId: string | null;
}
interface CaptureView extends Capture {
  id: string;
  confirmedAt: string;
}

function multipart(file: Buffer, fields: Record<string, string> = {}) {
  const boundary = '----ge-cap-boundary';
  const parts: Buffer[] = Object.entries(fields).map(([name, value]) =>
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
    ),
  );
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="p.png"\r\nContent-Type: image/png\r\n\r\n`,
    ),
    file,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  );
  return {
    payload: Buffer.concat(parts),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('POST /visits/:id/intake-captures', () => {
  let t: TestApp;
  let root: string;
  let api: ReturnType<typeof serviceWorkClient>;
  let tenantA: string;
  let locA: string;
  let locA2: string;
  let creator: string;
  let creatorMembership: string;
  let noMedia: string;
  let otherSite: string;
  let tenantB: string;
  let creatorB: string;

  /** The seeder lower-cases the id part of the plate; real plates are stored upper-case. */
  const upperPlate = async (visitId: string) => {
    await t.seed.query(
      `update vehicle set plate = upper(plate), normalized_plate = upper(normalized_plate)
       where id = (select vehicle_id from service_visit where id = $1)`,
      [visitId],
    );
    await t.seed.query(
      `update service_visit set plate_snapshot = upper(plate_snapshot) where id = $1`,
      [visitId],
    );
    return visitId;
  };
  const open = async (opts: { odometerKm?: number | null } = {}) =>
    upperPlate(await t.seed.visit(tenantA, locA, opts));
  const post = (visitId: string, captures: Capture[], token = creator) =>
    api.call('POST', `/visits/${visitId}/intake-captures`, token, { captures });
  const manual = (field: Capture['field'], confirmedValue: string): Capture => ({
    field,
    decision: 'manual',
    ocrCandidate: null,
    confirmedValue,
    mediaLinkId: null,
  });
  const plateOf = async (visitId: string) =>
    (await t.seed.query(`select plate_snapshot from service_visit where id = $1`, [visitId]))[0]!
      .plate_snapshot as string;
  const upload = async (visitId: string, token: string, fields: Record<string, string> = {}) => {
    const m = multipart(PNG, fields);
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/v1/visits/${visitId}/media`,
      headers: { authorization: `Bearer ${token}`, 'content-type': m.contentType },
      payload: m.payload,
    });
    expect(res.statusCode).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const rows = (visitId: string) =>
    t.seed.query(`select * from intake_capture where visit_id = $1 order by field_name`, [visitId]);

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'ge-cap-int-'));
    process.env.MEDIA_ROOT = root;
    t = await startTestApp();
    api = serviceWorkClient(t, 93);
    tenantA = await t.seed.tenant('cap A');
    locA = await t.seed.location(tenantA, 'cap A L1');
    locA2 = await t.seed.location(tenantA, 'cap A L2');
    tenantB = await t.seed.tenant('cap B');
    const locB = await t.seed.location(tenantB, 'cap B L1');
    const make = async (tenantId: string, name: string, perms: string[], locationIds: string[]) => {
      const userId = await t.seed.user(name, PW);
      const membershipId = await t.seed.membership(tenantId, userId, name, { locationIds });
      await t.seed.role(tenantId, membershipId, `${name} role`, perms);
      return { name, membershipId };
    };
    const c = await make(
      tenantA,
      'cap-creator',
      ['visit.create', 'media.add', 'media.void_open'],
      [locA],
    );
    creatorMembership = c.membershipId;
    creator = await api.token(c.name);
    noMedia = await api.token((await make(tenantA, 'cap-nomedia', ['visit.create'], [locA])).name);
    otherSite = await api.token(
      (await make(tenantA, 'cap-othersite', ['visit.create'], [locA2])).name,
    );
    creatorB = await api.token(
      (await make(tenantB, 'cap-creatorb', ['visit.create', 'media.add'], [locB])).name,
    );
  });
  afterAll(async () => {
    await t?.stop();
    await rm(root, { recursive: true, force: true });
    delete process.env.MEDIA_ROOT;
  });

  it('stores manual, confirmed and corrected rows and returns them', async () => {
    const visitId = await open({ odometerKm: 45210 });
    const plate = (await plateOf(visitId)).replace(/\s/g, '');
    await t.seed.query(
      `update vehicle set vin = 'WVWZZZ1JZXW000001', normalized_vin = 'WVWZZZ1JZXW000001' where id = (select vehicle_id from service_visit where id = $1)`,
      [visitId],
    );
    const res = await post(visitId, [
      { ...manual('plate', plate) },
      {
        field: 'vin',
        decision: 'corrected',
        ocrCandidate: 'WVWZZZ1JZXW00000I',
        confirmedValue: 'WVWZZZ1JZXW000001',
        mediaLinkId: null,
      },
      {
        field: 'odometer',
        decision: 'confirmed',
        ocrCandidate: '45210',
        confirmedValue: '45210',
        mediaLinkId: null,
      },
    ]);
    expect(res.statusCode).toBe(201);
    const items = res.json<{ items: CaptureView[] }>().items;
    expect(items.map((i) => [i.field, i.decision]).sort()).toEqual([
      ['odometer', 'confirmed'],
      ['plate', 'manual'],
      ['vin', 'corrected'],
    ]);
    const stored = await rows(visitId);
    expect(stored).toHaveLength(3);
    expect(stored.every((r) => r.confirmed_by_membership_id === creatorMembership)).toBe(true);
  });

  it('compares plate and VIN in normalized form and stores the normalized value', async () => {
    const visitId = await open();
    const spaced = (await plateOf(visitId)).toLowerCase();
    const res = await post(visitId, [manual('plate', spaced)]);
    expect(res.statusCode).toBe(201);
    const stored = (await rows(visitId))[0]!;
    expect(stored.confirmed_value).toBe(spaced.replace(/\s/g, '').toUpperCase());
  });

  it('treats a corrected decision whose values normalize equal as confirmed', async () => {
    const visitId = await open();
    const plate = (await plateOf(visitId)).replace(/\s/g, '');
    const res = await post(visitId, [
      {
        field: 'plate',
        decision: 'corrected',
        ocrCandidate: plate,
        confirmedValue: plate.toLowerCase(),
        mediaLinkId: null,
      },
    ]);
    expect(res.statusCode).toBe(201);
    expect((await rows(visitId))[0]!.decision).toBe('confirmed');
  });

  it('compares the odometer to the visit reading', async () => {
    const visitId = await open({ odometerKm: 1200 });
    expect((await post(visitId, [manual('odometer', '1200')])).statusCode).toBe(201);
  });

  it.each([
    ['another plate', 'plate', '06ZZZ999', 1000],
    ['another reading', 'odometer', '999', 1000],
    ['a non-numeric reading', 'odometer', '12ab', 1000],
    ['a VIN the vehicle lacks', 'vin', 'WVWZZZ1JZXW000001', 1000],
    ['an odometer the visit lacks', 'odometer', '1000', null],
  ] as const)(
    'rejects %s with 422 capture_mismatch and stores nothing',
    async (_n, field, value, km) => {
      const visitId = await open({ odometerKm: km });
      const res = await post(visitId, [manual(field, value)]);
      expect(res.statusCode).toBe(422);
      expect(res.json()).toMatchObject({ code: 'capture_mismatch' });
      expect(await rows(visitId)).toHaveLength(0);
    },
  );

  it('resolves mediaLinkId to the stored asset id', async () => {
    const visitId = await open();
    const linkId = await upload(visitId, creator);
    const plate = (await plateOf(visitId)).replace(/\s/g, '');
    const res = await post(visitId, [{ ...manual('plate', plate), mediaLinkId: linkId }]);
    expect(res.statusCode).toBe(201);
    expect(res.json<{ items: CaptureView[] }>().items[0]!.mediaLinkId).toBe(linkId);
    const [link] = await t.seed.query(`select asset_id from visit_media where id = $1`, [linkId]);
    expect((await rows(visitId))[0]!.asset_id).toBe(link!.asset_id);
  });

  it('rejects a voided link, an operation photo, another visit photo and another tenant link', async () => {
    const visitId = await open();
    const plate = (await plateOf(visitId)).replace(/\s/g, '');
    const voided = await upload(visitId, creator);
    const voidRes = await api.call('POST', `/visits/${visitId}/media/${voided}/void`, creator, {
      reason: 'blurry',
    });
    expect(voidRes.statusCode).toBe(200);
    const opId = await t.seed.operation(tenantA, visitId, creatorMembership);
    const opPhoto = await upload(visitId, creator, { operationId: opId });
    const otherVisit = await open();
    const foreign = await upload(otherVisit, creator);
    const visitB = await t.seed.visit(
      tenantB,
      (await t.seed.query(`select id from location where tenant_id = $1`, [tenantB]))[0]!
        .id as string,
    );
    const tenantBLink = await upload(visitB, creatorB);
    for (const mediaLinkId of [voided, opPhoto, foreign, tenantBLink]) {
      const res = await post(visitId, [{ ...manual('plate', plate), mediaLinkId }]);
      expect(res.statusCode).toBe(422);
      expect(res.json()).toMatchObject({ code: 'asset_invalid' });
    }
    expect(await rows(visitId)).toHaveLength(0);
  });

  it('lets a user without media.add post captures with a null link', async () => {
    const visitId = await open();
    const plate = (await plateOf(visitId)).replace(/\s/g, '');
    expect((await post(visitId, [manual('plate', plate)], noMedia)).statusCode).toBe(201);
  });

  it('refuses a second post for a field and keeps the first', async () => {
    const visitId = await open({ odometerKm: 77 });
    const plate = (await plateOf(visitId)).replace(/\s/g, '');
    expect((await post(visitId, [manual('plate', plate)])).statusCode).toBe(201);
    const again = await post(visitId, [manual('plate', plate), manual('odometer', '77')]);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: 'capture_exists' });
    expect(await rows(visitId)).toHaveLength(1);
  });

  it('refuses a closed visit', async () => {
    const visitId = await t.seed.visit(tenantA, locA, { status: 'closed' });
    const plate = (await plateOf(visitId)).replace(/\s/g, '');
    const res = await post(visitId, [manual('plate', plate)]);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'visit_not_open' });
  });

  it('refuses another location with 403 wrong_location', async () => {
    const visitId = await open();
    const plate = (await plateOf(visitId)).replace(/\s/g, '');
    const res = await post(visitId, [manual('plate', plate)], otherSite);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'wrong_location' });
  });

  it('hides another tenant visit with 404', async () => {
    const visitId = await open();
    expect((await post(visitId, [manual('plate', 'X')], creatorB)).statusCode).toBe(404);
  });

  it('stores nothing when one item is bad', async () => {
    const visitId = await open({ odometerKm: 50 });
    const plate = (await plateOf(visitId)).replace(/\s/g, '');
    const res = await post(visitId, [manual('plate', plate), manual('odometer', '51')]);
    expect(res.statusCode).toBe(422);
    expect(await rows(visitId)).toHaveLength(0);
  });

  it('writes one audit row per capture', async () => {
    const visitId = await open({ odometerKm: 90 });
    const plate = (await plateOf(visitId)).replace(/\s/g, '');
    await post(visitId, [manual('plate', plate), manual('odometer', '90')]);
    const audit = await t.seed.query(
      `select 1 from audit_event where subject_type = 'intake_capture' and tenant_id = $1 and after_data->>'visit_id' = $2`,
      [tenantA, visitId],
    );
    expect(audit).toHaveLength(2);
  });
});
