import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { HistoryWriter } from '../../src/front-desk/history/history.writer.js';
import { startTestApp, type TestApp } from '../support/app.js';
import {
  seedServiceWork,
  serviceWorkClient,
  type ServiceWorkTenant,
} from '../service-work/helpers.js';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('fake-image-body'),
]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('jfif-body')]);

interface MediaItem {
  id: string;
  visitId: string;
  operationId: string | null;
  purpose: 'intake' | 'operation';
  mimeType: string;
  voidedAt: string | null;
  addedBy: string;
}

function multipart(
  file: Buffer | null,
  fields: Record<string, string> = {},
  contentType = 'image/png',
) {
  const boundary = '----ge-test-boundary';
  const parts: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  if (file) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="../../evil.exe"\r\nContent-Type: ${contentType}\r\n\r\n`,
      ),
      file,
      Buffer.from('\r\n'),
    );
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    payload: Buffer.concat(parts),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('media', () => {
  let t: TestApp;
  let a: ServiceWorkTenant;
  let b: ServiceWorkTenant;
  let api: ReturnType<typeof serviceWorkClient>;
  let root: string;
  let tech: string;
  let reception: string;
  let chief: string;
  let otherSite: string;
  let techB: string;

  const upload = (
    visitId: string,
    file: Buffer | null,
    token = tech,
    fields: Record<string, string> = {},
    contentType = 'image/png',
  ) => {
    const m = multipart(file, fields, contentType);
    return t.app.inject({
      method: 'POST',
      url: `/api/v1/visits/${visitId}/media`,
      headers: { authorization: `Bearer ${token}`, 'content-type': m.contentType },
      payload: m.payload,
    });
  };
  const list = (visitId: string, token = tech) =>
    api.call('GET', `/visits/${visitId}/media`, token);
  const content = (linkId: string, token = tech) =>
    api.call('GET', `/media/${linkId}/content`, token);
  const voidLink = (visitId: string, linkId: string, token = tech) =>
    api.call('POST', `/visits/${visitId}/media/${linkId}/void`, token, { reason: 'blurry' });
  const openVisit = () => t.seed.visit(a.tenantId, a.locationId);
  const freeOp = async (visitId: string) =>
    (
      await api.call('POST', `/visits/${visitId}/operations`, tech, {
        kind: 'free',
        title: 'Wheel balance',
        note: 'Rear left',
      })
    ).json<{ id: string }>().id;
  const files = async () => {
    const out: string[] = [];
    const walk = async (dir: string) => {
      for (const e of await readdir(dir, { withFileTypes: true })) {
        if (e.isDirectory()) await walk(join(dir, e.name));
        else out.push(join(dir, e.name));
      }
    };
    await walk(root).catch(() => undefined);
    return out;
  };
  const rowCount = async (visitId: string) =>
    (await t.seed.query(`select 1 from visit_media where visit_id = $1`, [visitId])).length;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'ge-media-int-'));
    process.env.MEDIA_ROOT = root;
    process.env.MEDIA_MAX_BYTES = '4096';
    t = await startTestApp();
    api = serviceWorkClient(t, 73);
    a = await seedServiceWork(t, 'ma');
    b = await seedServiceWork(t, 'mb');
    tech = await api.token(a.technician.loginName);
    reception = await api.token(a.reception.loginName);
    chief = await api.token(a.chief.loginName);
    otherSite = await api.token(a.otherSite.loginName);
    techB = await api.token(b.technician.loginName);
  });
  afterAll(async () => {
    await t?.stop();
    await rm(root, { recursive: true, force: true });
    delete process.env.MEDIA_ROOT;
    delete process.env.MEDIA_MAX_BYTES;
  });

  it('uploads to the visit, lists it, serves the bytes and records the event and audit rows', async () => {
    const visitId = await openVisit();
    const res = await upload(visitId, PNG);
    expect(res.statusCode).toBe(201);
    const item = res.json<MediaItem>();
    expect(item).toMatchObject({
      visitId,
      operationId: null,
      purpose: 'intake',
      mimeType: 'image/png',
    });
    expect(item.addedBy).toBeTruthy();

    const listed = (await list(visitId)).json<{ media: MediaItem[] }>().media;
    expect(listed.map((m) => m.id)).toEqual([item.id]);

    const body = await content(item.id);
    expect(body.statusCode).toBe(200);
    expect(body.headers['content-type']).toBe('image/png');
    expect(body.headers['x-content-type-options']).toBe('nosniff');
    expect(String(body.headers['cache-control'])).toContain('private');
    expect(body.rawPayload.equals(PNG)).toBe(true);

    const events = await t.seed.query<{ event_code: string }>(
      `select event_code from record_history where visit_id = $1 and event_code like 'media.%'`,
      [visitId],
    );
    expect(events.map((e) => e.event_code)).toEqual(['media.added']);
    const audit = await t.seed.query(
      `select 1 from audit_event where subject_type in ('media_asset','visit_media') and tenant_id = $1`,
      [a.tenantId],
    );
    expect(audit.length).toBeGreaterThanOrEqual(2);
    const stored = await t.seed.query<{ storage_key: string; sha256: string }>(
      `select storage_key, sha256 from media_asset where tenant_id = $1 order by created_at desc limit 1`,
      [a.tenantId],
    );
    expect(stored[0]!.storage_key.startsWith(`${a.tenantId}/`)).toBe(true);
    expect(stored[0]!.storage_key).not.toContain('evil');
    expect(stored[0]!.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('links a photo to an operation of the visit and accepts jpeg', async () => {
    const visitId = await openVisit();
    const opId = await freeOp(visitId);
    const res = await upload(visitId, JPEG, tech, { operationId: opId }, 'image/jpeg');
    expect(res.statusCode).toBe(201);
    expect(res.json<MediaItem>()).toMatchObject({
      operationId: opId,
      purpose: 'operation',
      mimeType: 'image/jpeg',
    });
  });

  it('rejects an operation of another visit, an unknown one and a voided one', async () => {
    const visitId = await openVisit();
    const other = await openVisit();
    const foreignOp = await freeOp(other);
    const res = await upload(visitId, PNG, tech, { operationId: foreignOp });
    expect(res.statusCode).toBe(422);
    expect(res.json<{ code: string }>().code).toBe('operation_invalid');
    const unknown = await upload(visitId, PNG, tech, {
      operationId: '99999999-9999-4999-8999-999999999999',
    });
    expect(unknown.statusCode).toBe(422);

    const opId = await freeOp(visitId);
    const op = (await api.call('GET', `/visits/${visitId}/operations`, tech)).json<{
      operations: { id: string; version: number }[];
    }>().operations[0]!;
    await api.call('POST', `/visits/${visitId}/operations/${op.id}/void`, tech, {
      version: op.version,
    });
    const voided = await upload(visitId, PNG, tech, { operationId: opId });
    expect(voided.statusCode).toBe(422);
    expect(await rowCount(visitId)).toBe(0);
  });

  it('rejects a disguised file, an oversize file and a missing file without leaving bytes', async () => {
    const visitId = await openVisit();
    const before = (await files()).length;
    const fake = await upload(
      visitId,
      Buffer.from('MZ not really an image'),
      tech,
      {},
      'image/png',
    );
    expect(fake.statusCode).toBe(415);
    expect(fake.json<{ code: string }>().code).toBe('unsupported_media_type');
    const big = await upload(visitId, Buffer.concat([PNG, Buffer.alloc(5000)]));
    expect(big.statusCode).toBe(413);
    expect(big.json<{ code: string }>().code).toBe('file_too_large');
    const none = await upload(visitId, null);
    expect(none.statusCode).toBe(422);
    expect(await rowCount(visitId)).toBe(0);
    expect((await files()).length).toBe(before);
  });

  it('stops at 50 live photos, also under two parallel uploads', async () => {
    const visitId = await openVisit();
    await t.seed.query(
      `with a as (
         insert into media_asset (tenant_id, storage_key, mime_type, size_bytes, sha256, uploaded_by_membership_id)
         select $1, 'seed/' || $2 || '/' || g, 'image/png', 10, repeat('a',64), $3 from generate_series(1,49) g
         returning id, storage_key)
       insert into visit_media (tenant_id, visit_id, asset_id, purpose, linked_by_membership_id)
       select $1, $2::uuid, id, 'intake', $3 from a`,
      [a.tenantId, visitId, a.technician.membershipId],
    );
    const [one, two] = await Promise.all([upload(visitId, PNG), upload(visitId, PNG)]);
    expect([one.statusCode, two.statusCode].sort()).toEqual([201, 409]);
    const limited = [one, two].find((r) => r.statusCode === 409)!;
    expect(limited.json<{ code: string }>().code).toBe('media_limit_reached');
    expect(await rowCount(visitId)).toBe(50);
    const third = await upload(visitId, PNG);
    expect(third.statusCode).toBe(409);
  });

  it.each(['closed', 'canceled'] as const)('rejects add and void on a %s visit', async (status) => {
    const visitId = await openVisit();
    const added = (await upload(visitId, PNG)).json<MediaItem>();
    await t.seed.query(
      `update service_visit set status = $2::visit_status,
         closed_at = case when $2 = 'closed' then now() end,
         result_summary = case when $2 = 'closed' then 'done' end,
         cancellation_reason = case when $2 = 'canceled' then 'no show' end
       where id = $1`,
      [visitId, status],
    );
    const res = await upload(visitId, PNG);
    expect(res.statusCode).toBe(409);
    expect(res.json<{ code: string }>().code).toBe('visit_not_open');
    const v = await voidLink(visitId, added.id);
    expect(v.statusCode).toBe(409);
    expect(v.json<{ code: string }>().code).toBe('visit_not_open');
    expect((await list(visitId)).statusCode).toBe(200);
    expect((await content(added.id)).statusCode).toBe(200);
  });

  it('checks location and permission keys', async () => {
    const visitId = await openVisit();
    const wrong = await upload(visitId, PNG, otherSite);
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json<{ code: string }>().code).toBe('wrong_location');
    const noKey = await upload(visitId, PNG, reception);
    expect(noKey.statusCode).toBe(403);
    expect((await list(visitId, reception)).statusCode).toBe(403);
    expect((await list(visitId, chief)).statusCode).toBe(403);
    const added = (await upload(visitId, PNG)).json<MediaItem>();
    expect((await voidLink(visitId, added.id, reception)).statusCode).toBe(403);
    expect((await voidLink(visitId, added.id, otherSite)).statusCode).toBe(403);
  });

  it('voids a link: hidden from the list and content, bytes and rows kept, event written', async () => {
    const visitId = await openVisit();
    const added = (await upload(visitId, PNG)).json<MediaItem>();
    const filesBefore = (await files()).length;
    const res = await voidLink(visitId, added.id);
    expect(res.statusCode).toBe(200);
    expect(res.json<MediaItem>().voidedAt).toBeTruthy();
    expect((await list(visitId)).json<{ media: MediaItem[] }>().media).toHaveLength(0);
    expect((await content(added.id)).statusCode).toBe(404);
    expect((await files()).length).toBe(filesBefore);
    expect(await rowCount(visitId)).toBe(1);
    const again = await voidLink(visitId, added.id);
    expect(again.statusCode).toBe(409);
    const events = await t.seed.query<{ event_code: string }>(
      `select event_code from record_history where visit_id = $1 and event_code like 'media.%' order by occurred_at, id`,
      [visitId],
    );
    expect(events.map((e) => e.event_code)).toEqual(['media.added', 'media.voided']);
    const blank = await api.call('POST', `/visits/${visitId}/media/${added.id}/void`, tech, {
      reason: '  ',
    });
    expect(blank.statusCode).toBe(400);
  });

  it('keeps another tenant out: guessed ids give 404 and listing is empty', async () => {
    const visitId = await openVisit();
    const added = (await upload(visitId, PNG)).json<MediaItem>();
    expect((await list(visitId, techB)).statusCode).toBe(404);
    expect((await content(added.id, techB)).statusCode).toBe(404);
    expect((await voidLink(visitId, added.id, techB)).statusCode).toBe(404);
    expect((await upload(visitId, PNG, techB)).statusCode).toBe(404);
    expect((await content('99999999-9999-4999-8999-999999999999')).statusCode).toBe(404);
    expect((await api.call('GET', `/media/${added.id}/content`, null)).statusCode).toBe(401);
  });

  it('removes the written bytes and leaves no rows when the transaction fails', async () => {
    const visitId = await openVisit();
    const before = (await files()).length;
    const writer = t.app.get(HistoryWriter, { strict: false });
    const spy = vi.spyOn(writer, 'record').mockRejectedValueOnce(new Error('boom'));
    const res = await upload(visitId, PNG);
    spy.mockRestore();
    expect(res.statusCode).toBe(500);
    expect(await rowCount(visitId)).toBe(0);
    expect((await files()).length).toBe(before);
  });

  it('never puts a photo on a visit that a racing close has already closed', async () => {
    const visitId = await openVisit();
    const [photo, closed] = await Promise.all([
      upload(visitId, PNG),
      api.call('POST', `/visits/${visitId}/close`, chief, {
        version: 1,
        resultSummary: 'done',
        pickupName: 'Ali',
      }),
    ]);
    expect([200, 409]).toContain(closed.statusCode);
    if (closed.statusCode === 200) {
      expect([201, 409]).toContain(photo.statusCode);
    } else {
      expect(photo.statusCode).toBe(201);
    }
    const rows = await t.seed.query<{ closed: boolean }>(
      `select (v.status <> 'open') as closed from service_visit v where v.id = $1`,
      [visitId],
    );
    if (rows[0]!.closed && photo.statusCode === 201) {
      const events = await t.seed.query<{ event_code: string; occurred_at: Date }>(
        `select event_code, occurred_at from record_history where visit_id = $1 order by occurred_at, id`,
        [visitId],
      );
      const codes = events.map((e) => e.event_code);
      expect(codes.indexOf('media.added')).toBeLessThan(codes.indexOf('visit.closed'));
    }
  });
});
