#!/usr/bin/env node
// Verifies a built PWA bundle: node scripts/check-pwa.mjs <distDir> <scope> [--deny <lit>,<lit>]
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [distDir, scope, ...rest] = process.argv.slice(2);
if (!distDir || !scope) {
  console.error('usage: check-pwa.mjs <distDir> <scope> [--deny <lit>,<lit>]');
  process.exit(2);
}
const denyIdx = rest.indexOf('--deny');
const deny = denyIdx >= 0 && rest[denyIdx + 1] ? rest[denyIdx + 1].split(',').filter(Boolean) : [];

const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
};

const manifestPath = join(distDir, 'manifest.webmanifest');
if (!existsSync(manifestPath)) {
  failures.push(`missing ${manifestPath}`);
} else {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  for (const key of ['id', 'scope', 'start_url']) {
    check(
      manifest[key] === scope,
      `manifest.${key} is ${JSON.stringify(manifest[key])}, expected "${scope}"`,
    );
  }
  const sizes = (manifest.icons ?? []).map((icon) => icon.sizes);
  for (const size of ['192x192', '512x512'])
    check(sizes.includes(size), `manifest has no ${size} icon`);
  for (const icon of manifest.icons ?? []) {
    check(existsSync(join(distDir, icon.src)), `icon file missing: ${icon.src}`);
  }
}

const swPath = join(distDir, 'sw.js');
if (!existsSync(swPath)) {
  failures.push(`missing ${swPath}`);
} else {
  const sw = readFileSync(swPath, 'utf8');
  for (const literal of deny)
    check(sw.includes(literal), `sw.js does not contain deny pattern ${literal}`);
}

const indexPath = join(distDir, 'index.html');
if (!existsSync(indexPath)) {
  failures.push(`missing ${indexPath}`);
} else {
  const html = readFileSync(indexPath, 'utf8');
  const inline = [...html.matchAll(/<script\b([^>]*)>/gi)].filter(
    ([, attrs]) => !/\bsrc\s*=/i.test(attrs),
  );
  check(inline.length === 0, `index.html has ${inline.length} inline <script> tag(s)`);
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`✗ ${failure}`);
  process.exit(1);
}
console.log(`✓ PWA bundle ${distDir} OK (scope ${scope})`);
