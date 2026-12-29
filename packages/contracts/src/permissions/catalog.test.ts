import { describe, expect, it } from 'vitest';
import { PERMISSION_GROUPS, PERMISSION_KEYS, permissionKeySchema } from './catalog.js';

describe('permission catalog', () => {
  it('has 31 unique keys across six groups', () => {
    expect(Object.keys(PERMISSION_GROUPS)).toHaveLength(6);
    expect(PERMISSION_KEYS).toHaveLength(31);
    expect(new Set(PERMISSION_KEYS).size).toBe(31);
  });

  it('rejects keys outside the catalog', () => {
    expect(permissionKeySchema.safeParse('visit.close').success).toBe(true);
    expect(permissionKeySchema.safeParse('platform.provision').success).toBe(false);
  });
});
