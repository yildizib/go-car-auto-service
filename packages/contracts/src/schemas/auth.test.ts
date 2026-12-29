import { describe, expect, it } from 'vitest';
import {
  LoginRequestSchema,
  PasswordChangeRequestSchema,
  SelectLocationRequestSchema,
  SelectTenantRequestSchema,
  SessionViewSchema,
} from './auth.js';

describe('auth schemas', () => {
  it('accepts a login request and trims the login name', () => {
    const parsed = LoginRequestSchema.parse({ loginName: ' ayse ', password: 'x' });
    expect(parsed.loginName).toBe('ayse');
  });

  it('rejects an empty login name or password', () => {
    expect(LoginRequestSchema.safeParse({ loginName: '', password: 'x' }).success).toBe(false);
    expect(LoginRequestSchema.safeParse({ loginName: 'a', password: '' }).success).toBe(false);
  });

  it('requires a new password of at least 10 characters that differs from the current one', () => {
    expect(
      PasswordChangeRequestSchema.safeParse({ currentPassword: 'old', newPassword: 'short' })
        .success,
    ).toBe(false);
    expect(
      PasswordChangeRequestSchema.safeParse({
        currentPassword: 'same-password-1',
        newPassword: 'same-password-1',
      }).success,
    ).toBe(false);
    expect(
      PasswordChangeRequestSchema.safeParse({
        currentPassword: 'old',
        newPassword: 'a-much-longer-one',
      }).success,
    ).toBe(true);
  });

  it('describes a session before tenant selection with empty locations and permissions', () => {
    const view = SessionViewSchema.parse({
      user: { id: '8f14e45f-ceea-467a-9575-8a1d6c0b5a11', loginName: 'ayse' },
      passwordChangeRequired: false,
      memberships: [],
      tenantId: null,
      activeLocation: null,
      locations: [],
      permissions: [],
    });
    expect(view.tenantId).toBeNull();
  });

  it('rejects an unknown permission key', () => {
    const base = {
      user: { id: '8f14e45f-ceea-467a-9575-8a1d6c0b5a11', loginName: 'a' },
      passwordChangeRequired: false,
      memberships: [],
      tenantId: null,
      activeLocation: null,
      locations: [],
    };
    expect(SessionViewSchema.safeParse({ ...base, permissions: ['nope.nothing'] }).success).toBe(
      false,
    );
  });

  it('requires uuids for tenant and location selection', () => {
    expect(SelectTenantRequestSchema.safeParse({ tenantId: 'nope' }).success).toBe(false);
    expect(SelectLocationRequestSchema.safeParse({ locationId: 'nope' }).success).toBe(false);
    expect(
      SelectTenantRequestSchema.safeParse({ tenantId: '8f14e45f-ceea-467a-9575-8a1d6c0b5a11' })
        .success,
    ).toBe(true);
  });
});
