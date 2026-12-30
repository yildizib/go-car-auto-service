// A scripted working day against the local Compose stack. Run through scripts/check-load.sh.
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';

import { createPlatformAdmin } from '../support/stack.ts';
import { totpNow } from '../support/totp.ts';
import { evaluate, THRESHOLDS, type RequestKind, type RequestResult } from './stats.ts';

const PROFILES = {
  ci: { users: 10, seconds: 30 },
  full: { users: 20, seconds: 300 },
} as const;
type Profile = keyof typeof PROFILES;

const profileName = (process.argv[process.argv.indexOf('--profile') + 1] ?? 'ci') as Profile;
const profile = PROFILES[profileName];
if (!profile) throw new Error(`Unknown profile "${profileName}" (use ci or full)`);

const base = (process.env.E2E_BASE_URL ?? 'http://localhost:8080').replace(/\/$/u, '');
const host = new URL(base).hostname;
if (!['localhost', '127.0.0.1', '[::1]'].includes(host) && process.env.LOAD_ALLOW_REMOTE !== '1') {
  throw new Error(`Refusing to load test ${base}: only the local stack is allowed`);
}

const results: RequestResult[] = [];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const suffix = randomBytes(4).toString('hex');
let plateSeq = 0;
const nextPlate = () => `34 LD ${(plateSeq++).toString(36).toUpperCase().padStart(4, '0')}`;

async function call(
  method: string,
  path: string,
  options: { token?: string; json?: unknown; form?: FormData; kind?: RequestKind } = {},
): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  let body: BodyInit | null = null;
  if (options.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.json);
  } else if (options.form) {
    body = options.form;
  }
  const start = performance.now();
  const res = await fetch(`${base}/api/v1${path}`, { method, headers, body });
  const text = await res.text();
  const ms = performance.now() - start;
  if (options.kind) results.push({ kind: options.kind, ms, status: res.status });
  try {
    return { status: res.status, body: text ? JSON.parse(text) : null };
  } catch {
    return { status: res.status, body: text };
  }
}

async function must<T>(label: string, p: Promise<{ status: number; body: unknown }>): Promise<T> {
  const res = await p;
  if (res.status >= 300)
    throw new Error(`${label} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as T;
}

async function seedTenant(): Promise<string> {
  const root = createPlatformAdmin();
  const challenge = await must<{ challengeToken: string }>(
    'platform login',
    call('POST', '/platform/auth/login', {
      json: { loginName: root.loginName, password: root.password },
    }),
  );
  const session = await must<{ accessToken: string }>(
    'platform totp',
    call('POST', '/platform/auth/totp', {
      json: { challengeToken: challenge.challengeToken, code: totpNow(root.secret) },
    }),
  );
  const adminLogin = `load-admin-${suffix}`;
  const provisioned = await must<{ temporaryPassword: string }>(
    'provision',
    call('POST', '/platform/tenants', {
      token: session.accessToken,
      json: {
        name: `Load ${suffix}`,
        defaultLocale: 'tr',
        location: { name: 'Merkez', timeZone: 'Europe/Istanbul' },
        admin: { loginName: adminLogin, displayName: 'Load Admin' },
      },
    }),
  );
  const first = await must<{ accessToken: string }>(
    'first sign-in',
    call('POST', '/auth/login', {
      json: { loginName: adminLogin, password: provisioned.temporaryPassword },
    }),
  );
  const password = `Load-${randomBytes(9).toString('base64url')}`;
  await must(
    'change password',
    call('POST', '/auth/password', {
      token: first.accessToken,
      json: { currentPassword: provisioned.temporaryPassword, newPassword: password },
    }),
  );
  const signedIn = await must<{ accessToken: string }>(
    'sign-in',
    call('POST', '/auth/login', { json: { loginName: adminLogin, password } }),
  );
  return signedIn.accessToken;
}

async function newVisit(token: string, label: string, kind: RequestKind): Promise<string> {
  const customer = await must<{ customer: { id: string } }>(
    'customer',
    call('POST', '/customers', { token, kind, json: { kind: 'person', displayName: label } }),
  );
  const vehicle = await must<{ id: string }>(
    'vehicle',
    call('POST', '/vehicles', {
      token,
      kind,
      json: { plate: nextPlate(), customerId: customer.customer.id },
    }),
  );
  const visit = await must<{ visit: { id: string } }>(
    'visit',
    call('POST', '/visits', {
      token,
      kind,
      json: {
        customerId: customer.customer.id,
        vehicleId: vehicle.id,
        odometerKm: 6200,
        dropoff: { name: label, phone: '+905551112233' },
      },
    }),
  );
  return visit.visit.id;
}

function photo(): FormData {
  // The server sniffs the JPEG magic bytes only; the rest is random filler of about 300 KB.
  const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(300 * 1024)]);
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: 'image/jpeg' }), 'load.jpg');
  return form;
}

async function virtualUser(index: number, token: string, pool: string[], until: number) {
  let n = 0;
  while (Date.now() < until) {
    const roll = Math.random();
    if (roll < 0.7) {
      if (Math.random() < 0.5) {
        const from = new Date(Date.now() - 24 * 3600_000).toISOString();
        const to = new Date(Date.now() + 24 * 3600_000).toISOString();
        await call('GET', `/visits?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, {
          token,
          kind: 'read',
        });
      } else {
        const id = pool[Math.floor(Math.random() * pool.length)]!;
        await call('GET', `/visits/${id}`, { token, kind: 'read' });
      }
    } else if (roll < 0.9) {
      await newVisit(token, `Load ${suffix} u${index} n${n++}`, 'write');
    } else {
      const id = await newVisit(token, `Load ${suffix} u${index} p${n++}`, 'write');
      await call('POST', `/visits/${id}/media`, { token, kind: 'upload', form: photo() });
    }
    await sleep(100 + Math.random() * 200);
  }
}

const token = await seedTenant();
const pool = await Promise.all(
  Array.from({ length: 5 }, (_, i) => newVisit(token, `Load ${suffix} seed ${i}`, 'write')),
);
results.length = 0; // seeding is not part of the measured day
const until = Date.now() + profile.seconds * 1000;
console.log(`load: profile ${profileName}, ${profile.users} users, ${profile.seconds} s, ${base}`);
await Promise.all(
  Array.from({ length: profile.users }, (_, i) => virtualUser(i, token, pool, until)),
);

const { table, failures } = evaluate(results, THRESHOLDS);
console.table(table);
const outDir = join(import.meta.dirname, '..', '..', 'load-output');
mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, 'summary.json'),
  JSON.stringify({ profile: profileName, thresholds: THRESHOLDS, table, failures }, null, 2),
);
if (failures.length > 0) {
  for (const f of failures) console.error(`load: ${f}`);
  process.exit(1);
}
console.log('load: all thresholds met');
