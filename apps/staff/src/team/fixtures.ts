import { json, LOC_A, LOC_B, sessionView, TENANT_A } from '../testing/render-app.js';

export const ROLE_ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const ROLE_ADVISOR = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const MEMBERSHIP_1 = '66666666-6666-4666-8666-666666666666';

export const ALL_MANAGE = ['user.manage', 'role.manage', 'location.manage'];

export const refreshWith = (permissions: string[]) => () =>
  json(200, {
    accessToken: 'access-1',
    session: sessionView({ permissions, tenantId: TENANT_A, locations: [LOC_A, LOC_B] }),
  });

export const user = (overrides: Record<string, unknown> = {}) => ({
  membershipId: MEMBERSHIP_1,
  userId: '55555555-5555-4555-8555-555555555555',
  loginName: 'ayse',
  displayName: 'Ayşe Usta',
  status: 'active',
  roleIds: [ROLE_ADMIN],
  locationIds: [LOC_A.id],
  mustChangePassword: false,
  version: 3,
  ...overrides,
});

export const adminRole = {
  id: ROLE_ADMIN,
  name: 'Tenant Admin',
  protectedAdmin: true,
  status: 'active',
  permissions: ['user.manage', 'role.manage', 'location.manage'],
  version: 1,
};
export const advisorRole = {
  id: ROLE_ADVISOR,
  name: 'Danışman',
  protectedAdmin: false,
  status: 'active',
  permissions: ['customer.read'],
  version: 2,
};
export const location = (l: typeof LOC_A, version = 1) => ({ ...l, status: 'active', version });

export const TEMPLATE_ID = '77777777-7777-4777-8777-777777777777';
export const REVISION_ID = '88888888-8888-4888-8888-888888888888';

export const templateItem = (n: number) => ({
  id: `99999999-9999-4999-8999-99999999999${n}`,
  sortOrder: n,
  labelTr: `Madde ${n}`,
  labelEn: `Item ${n}`,
  labelEs: `Elemento ${n}`,
});

export const revision = (overrides: Record<string, unknown> = {}) => ({
  id: REVISION_ID,
  revisionNo: 1,
  titleTr: 'Periyodik bakım',
  titleEn: 'Periodic service',
  titleEs: 'Mantenimiento periódico',
  suggestAtKm: 15000,
  publishedAt: null,
  version: 2,
  items: [templateItem(1)],
  ...overrides,
});

export const templateView = (overrides: Record<string, unknown> = {}) => ({
  id: TEMPLATE_ID,
  code: 'PERIODIC',
  status: 'active',
  version: 4,
  revisions: [revision()],
  ...overrides,
});

export const listEntry = (overrides: Record<string, unknown> = {}) => ({
  id: TEMPLATE_ID,
  code: 'PERIODIC',
  status: 'active',
  version: 4,
  latestPublished: null,
  hasDraft: true,
  ...overrides,
});

export const TEMPLATE_URL = `/api/v1/templates/${TEMPLATE_ID}`;
export const REVISION_URL = `${TEMPLATE_URL}/revisions/${REVISION_ID}`;
