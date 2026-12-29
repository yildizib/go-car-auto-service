#!/usr/bin/env node
// Verifies the repository is licensed AGPL-3.0-or-later: LICENSE text + every manifest.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SPDX = 'AGPL-3.0-or-later';
const root = process.cwd();
const errors = [];

const licensePath = join(root, 'LICENSE');
if (!existsSync(licensePath)) {
  errors.push('LICENSE is missing');
} else {
  const text = readFileSync(licensePath, 'utf8');
  if (
    !text.includes('GNU AFFERO GENERAL PUBLIC LICENSE') ||
    !text.includes('Version 3, 19 November 2007')
  ) {
    errors.push('LICENSE is not the GNU AGPLv3 text');
  }
}

const manifests = ['package.json', 'e2e/package.json'];
for (const dir of ['apps', 'packages']) {
  for (const name of readdirSync(join(root, dir))) {
    if (existsSync(join(root, dir, name, 'package.json')))
      manifests.push(join(dir, name, 'package.json'));
  }
}
for (const m of manifests) {
  const license = JSON.parse(readFileSync(join(root, m), 'utf8')).license;
  if (license !== SPDX)
    errors.push(`${m}: license is ${JSON.stringify(license)}, expected "${SPDX}"`);
}

const pyproject = join(root, 'apps/ocr/pyproject.toml');
if (!readFileSync(pyproject, 'utf8').includes(`license = "${SPDX}"`)) {
  errors.push(`apps/ocr/pyproject.toml: missing license = "${SPDX}"`);
}

if (errors.length) {
  for (const e of errors) console.error(`✗ ${e}`);
  process.exit(1);
}
console.log(`license ok: ${SPDX} (${manifests.length} manifests + pyproject)`);
