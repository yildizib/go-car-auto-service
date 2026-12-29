import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildOpenApi, createApp } from '../app/app.js';

// The pg pool connects lazily, so building the document needs no database.
process.env.DATABASE_URL ??= 'postgres://openapi:openapi@127.0.0.1:1/openapi';

const out = resolve(import.meta.dirname, '../../../../packages/api-client/openapi.json');
const app = await createApp();
const doc = buildOpenApi(app);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(doc, null, 2)}\n`);
await app.close();
console.log(`wrote ${out}`);
