import { describe, expect, it } from 'vitest';
import {
  CreateLocationRequestSchema,
  CreateRoleRequestSchema,
  CreateUserRequestSchema,
  UpdateUserRequestSchema,
} from './tenant-admin.js';

describe('tenant admin contracts', () => {
  it('accepts IANA zones and rejects unknown ones', () => {
    expect(
      CreateLocationRequestSchema.safeParse({ name: 'A', timeZone: 'Europe/Madrid' }).success,
    ).toBe(true);
    expect(CreateLocationRequestSchema.safeParse({ name: 'A', timeZone: 'UTC' }).success).toBe(
      true,
    );
    expect(
      CreateLocationRequestSchema.safeParse({ name: 'A', timeZone: 'Mars/Base' }).success,
    ).toBe(false);
  });

  it('rejects permission keys outside the catalog', () => {
    expect(
      CreateRoleRequestSchema.safeParse({ name: 'R', permissions: ['visit.read'] }).success,
    ).toBe(true);
    expect(
      CreateRoleRequestSchema.safeParse({ name: 'R', permissions: ['root.all'] }).success,
    ).toBe(false);
  });

  it('requires a version on updates and uuid lists on create', () => {
    expect(UpdateUserRequestSchema.safeParse({ displayName: 'X' }).success).toBe(false);
    expect(UpdateUserRequestSchema.safeParse({ displayName: 'X', version: 1 }).success).toBe(true);
    expect(
      CreateUserRequestSchema.safeParse({
        loginName: 'a',
        displayName: 'A',
        roleIds: ['nope'],
        locationIds: [],
      }).success,
    ).toBe(false);
  });
});
