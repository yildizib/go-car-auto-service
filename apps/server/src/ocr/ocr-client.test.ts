import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { OcrClient } from './ocr-client.js';

type Handler = (req: IncomingMessage, body: Buffer) => { status: number; body?: unknown } | 'hang';

let server: Server | undefined;
let calls = 0;
let lastBody = '';

async function start(handler: Handler): Promise<string> {
  calls = 0;
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      calls += 1;
      const buffer = Buffer.concat(chunks);
      lastBody = buffer.toString('latin1');
      const out = handler(req, buffer);
      if (out === 'hang') return;
      res.writeHead(out.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out.body ?? {}));
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterEach(async () => {
  server?.closeAllConnections();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
  server = undefined;
});

const image = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

describe('OcrClient', () => {
  it('maps a candidate', async () => {
    const url = await start(() => ({
      status: 200,
      body: { candidate: '34ABC123', confidence: 0.93 },
    }));
    const client = new OcrClient({ OCR_URL: url, OCR_ENABLED: true, OCR_TIMEOUT_MS: 2000 });
    await expect(client.scan(image, 'plate')).resolves.toEqual({
      available: true,
      candidate: '34ABC123',
      confidence: 0.93,
    });
    expect(lastBody).toContain('name="field"');
    expect(lastBody).toContain('plate');
  });

  it('maps null candidate to available true', async () => {
    const url = await start(() => ({ status: 200, body: { candidate: null, confidence: null } }));
    const client = new OcrClient({ OCR_URL: url, OCR_ENABLED: true, OCR_TIMEOUT_MS: 2000 });
    await expect(client.scan(image, 'vin')).resolves.toEqual({
      available: true,
      candidate: null,
      confidence: null,
    });
  });

  it('treats 422 and 500 as available false', async () => {
    for (const status of [422, 500, 503]) {
      const url = await start(() => ({ status, body: { code: 'invalid_image' } }));
      const client = new OcrClient({ OCR_URL: url, OCR_ENABLED: true, OCR_TIMEOUT_MS: 2000 });
      await expect(client.scan(image, 'odometer')).resolves.toEqual({
        available: false,
        candidate: null,
        confidence: null,
      });
      await new Promise((resolve) => server!.close(resolve));
      server = undefined;
    }
  });

  it('treats a malformed answer as available false', async () => {
    const url = await start(() => ({ status: 200, body: { candidate: 42 } }));
    const client = new OcrClient({ OCR_URL: url, OCR_ENABLED: true, OCR_TIMEOUT_MS: 2000 });
    expect((await client.scan(image, 'plate')).available).toBe(false);
  });

  it('treats a timeout as available false within the timeout', async () => {
    const url = await start(() => 'hang');
    const client = new OcrClient({ OCR_URL: url, OCR_ENABLED: true, OCR_TIMEOUT_MS: 150 });
    const started = Date.now();
    const result = await client.scan(image, 'plate');
    expect(result.available).toBe(false);
    expect(Date.now() - started).toBeLessThan(1500);
  });

  it('treats connection refused as available false', async () => {
    const client = new OcrClient({
      OCR_URL: 'http://127.0.0.1:1',
      OCR_ENABLED: true,
      OCR_TIMEOUT_MS: 1000,
    });
    expect((await client.scan(image, 'plate')).available).toBe(false);
  });

  it('does not call OCR when disabled', async () => {
    const url = await start(() => ({ status: 200, body: { candidate: 'X', confidence: 1 } }));
    const client = new OcrClient({ OCR_URL: url, OCR_ENABLED: false, OCR_TIMEOUT_MS: 2000 });
    expect((await client.scan(image, 'plate')).available).toBe(false);
    expect(calls).toBe(0);
  });
});
