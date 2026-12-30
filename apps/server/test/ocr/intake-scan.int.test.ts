import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ENV } from '../../src/config/config.module.js';
import type { Env } from '../../src/config/env.js';
import { startTestApp, type TestApp } from '../support/app.js';
import { PW, serviceWorkClient } from '../service-work/helpers.js';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('fake-image-body'),
]);
const HEIC = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from('ftypheic'),
  Buffer.from('0000000000000000'),
]);

type Mode = 'candidate' | 'none' | 'error' | 'hang';

function multipart(file: Buffer | null, fields: Record<string, string>) {
  const boundary = '----ge-scan-boundary';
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
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="scan"\r\nContent-Type: application/octet-stream\r\n\r\n`,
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

describe('POST /intake/scan', () => {
  let t: TestApp;
  let ocr: Server;
  let mode: Mode = 'candidate';
  let calls = 0;
  let tenantA: string;
  let tenantB: string;
  let api: ReturnType<typeof serviceWorkClient>;
  let staff: string;
  let noPerm: string;
  let noLocation: string;
  let auditB: string;
  let ip = 0;

  const scan = (
    file: Buffer | null,
    fields: Record<string, string> = { field: 'plate' },
    token = staff,
    remoteAddress = `10.91.${Math.floor(++ip / 250)}.${(ip % 250) + 1}`,
  ) => {
    const m = multipart(file, fields);
    return t.app.inject({
      method: 'POST',
      url: '/api/v1/intake/scan',
      headers: { authorization: `Bearer ${token}`, 'content-type': m.contentType },
      payload: m.payload,
      remoteAddress,
    });
  };
  const auditRows = (tenantId: string) =>
    t.seed.query(
      `select actor_user_id, location_id, after_data from audit_event where action = 'ocr.scan' and tenant_id = $1`,
      [tenantId],
    );

  beforeAll(async () => {
    ocr = createServer((req, res) => {
      calls += 1;
      req.resume();
      if (mode === 'hang') return;
      if (mode === 'error') {
        res.statusCode = 500;
        res.end('boom');
        return;
      }
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify(
          mode === 'candidate'
            ? { candidate: '34ABC123', confidence: 0.93 }
            : { candidate: null, confidence: null },
        ),
      );
    });
    await new Promise<void>((resolve) => ocr.listen(0, '127.0.0.1', resolve));
    process.env.OCR_URL = `http://127.0.0.1:${(ocr.address() as AddressInfo).port}`;
    process.env.MEDIA_MAX_BYTES = '4096';
    t = await startTestApp();
    api = serviceWorkClient(t, 92);

    tenantA = await t.seed.tenant('scan A');
    const locA = await t.seed.location(tenantA, 'scan A L1');
    tenantB = await t.seed.tenant('scan B');
    const locB = await t.seed.location(tenantB, 'scan B L1');
    const make = async (tenantId: string, name: string, perms: string[], locationIds: string[]) => {
      const userId = await t.seed.user(name, PW);
      const membershipId = await t.seed.membership(tenantId, userId, name, { locationIds });
      await t.seed.role(tenantId, membershipId, `${name} role`, perms);
      return name;
    };
    staff = await api.token(await make(tenantA, 'scan-staff', ['visit.create'], [locA]));
    noPerm = await api.token(await make(tenantA, 'scan-noperm', ['visit.read'], [locA]));
    noLocation = await api.token(await make(tenantA, 'scan-noloc', ['visit.create'], []));
    auditB = await api.token(await make(tenantB, 'scan-auditb', ['audit.read'], [locB]));
  });
  afterAll(async () => {
    await t?.stop();
    await new Promise((resolve) => ocr.close(resolve));
    delete process.env.OCR_URL;
    delete process.env.MEDIA_MAX_BYTES;
  });
  beforeEach(() => {
    mode = 'candidate';
    calls = 0;
    const env = t.app.get<Env>(ENV);
    env.OCR_ENABLED = true;
    env.OCR_TIMEOUT_MS = 2000;
  });

  it('returns the candidate and audits the scan without the value', async () => {
    const before = (await auditRows(tenantA)).length;
    const res = await scan(PNG);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ available: true, candidate: '34ABC123', confidence: 0.93 });
    const rows = await auditRows(tenantA);
    expect(rows).toHaveLength(before + 1);
    const last = rows[rows.length - 1] as { after_data: unknown; actor_user_id: string };
    expect(last.after_data).toEqual({
      field: 'plate',
      available: true,
      found: true,
      confidence: 0.93,
    });
    expect(JSON.stringify(rows)).not.toContain('34ABC123');
    expect(last.actor_user_id).toBeTruthy();
  });

  it('reports available with no candidate when nothing was read', async () => {
    mode = 'none';
    const res = await scan(PNG, { field: 'odometer' });
    expect(res.json()).toEqual({ available: true, candidate: null, confidence: null });
  });

  it.each([
    ['the service errors', 'error'],
    ['the service is slow', 'hang'],
  ] as const)('answers 200 unavailable when %s', async (_name, m) => {
    mode = m;
    t.app.get<Env>(ENV).OCR_TIMEOUT_MS = 300;
    const res = await scan(PNG);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ available: false, candidate: null, confidence: null });
  });

  it('answers 200 unavailable when OCR is switched off, without calling it', async () => {
    t.app.get<Env>(ENV).OCR_ENABLED = false;
    const res = await scan(PNG);
    expect(res.json()).toEqual({ available: false, candidate: null, confidence: null });
    expect(calls).toBe(0);
  });

  it.each([
    ['a HEIC photo', HEIC],
    ['plain text', Buffer.from('not an image at all')],
  ])('rejects %s with 415 before calling OCR', async (_name, file) => {
    const res = await scan(file);
    expect(res.statusCode).toBe(415);
    expect(res.json()).toMatchObject({ code: 'unsupported_media_type' });
    expect(calls).toBe(0);
  });

  it('rejects a missing or empty file with 422', async () => {
    expect((await scan(null)).statusCode).toBe(422);
    expect((await scan(Buffer.alloc(0))).statusCode).toBe(422);
    expect(calls).toBe(0);
  });

  it('rejects an oversized file with 413', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(8192)]);
    const res = await scan(big);
    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ code: 'file_too_large' });
    expect(calls).toBe(0);
  });

  it('rejects an unknown or missing field with 400', async () => {
    for (const fields of [{ field: 'colour' }, {}] as Record<string, string>[]) {
      const res = await scan(PNG, fields);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ code: 'field_invalid' });
    }
    expect(calls).toBe(0);
  });

  it('refuses a user without visit.create and audits the denial', async () => {
    const res = await scan(PNG, { field: 'plate' }, noPerm);
    expect(res.statusCode).toBe(403);
    expect(calls).toBe(0);
    const denied = await t.seed.query(
      `select 1 from audit_event where action = 'access.denied' and tenant_id = $1`,
      [tenantA],
    );
    expect(denied.length).toBeGreaterThan(0);
  });

  it('refuses a user with no usable location', async () => {
    const res = await scan(PNG, { field: 'plate' }, noLocation);
    expect([403, 409]).toContain(res.statusCode);
    expect(calls).toBe(0);
  });

  it('refuses a request without a token', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/api/v1/intake/scan' });
    expect(res.statusCode).toBe(401);
  });

  it('keeps the audit row inside its own tenant', async () => {
    await scan(PNG);
    const res = await api.call('GET', '/audit', auditB);
    expect(res.statusCode).toBe(200);
    expect(JSON.stringify(res.json())).not.toContain('ocr.scan');
  });

  it('limits one address to 30 scans a minute', async () => {
    const same = '10.92.9.9';
    let last = 0;
    for (let i = 0; i < 31; i += 1) {
      last = (await scan(PNG, { field: 'plate' }, staff, same)).statusCode;
    }
    expect(last).toBe(429);
  });
});
