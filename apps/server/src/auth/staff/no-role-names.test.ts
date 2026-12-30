import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const ROLE_NAMES = /['"`](Tenant Admin|Chief|Reception|Technician)['"`]/;
/** Lockout safeguards and the default-role seed; none of them decide who may do a business action. */
const ALLOWED = [
  'apps/server/src/db/schema/permissions-catalog.ts',
  'apps/server/src/db/schema/identity.ts',
  'apps/server/src/tenant-admin/admin-guard.service.ts',
  'apps/server/src/tenant-admin/roles/roles.service.ts',
  'apps/server/src/platform/tenants/tenants.service.ts',
  'apps/staff/src/team/role-form.tsx',
  'apps/staff/src/team/roles-tab.tsx',
];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === 'node_modules' ? [] : sources(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== 'fixtures.ts'
      ? [full]
      : [];
  });
}

describe('permission-only authorization', () => {
  it('authorization never reads role names', () => {
    const offenders: string[] = [];
    for (const app of ['apps/server/src', 'apps/staff/src']) {
      for (const file of sources(join(ROOT, app))) {
        const rel = relative(ROOT, file);
        if (ALLOWED.includes(rel)) continue;
        const text = readFileSync(file, 'utf8');
        if (ROLE_NAMES.test(text) || /protectedAdmin|protected_admin/.test(text))
          offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });
});
