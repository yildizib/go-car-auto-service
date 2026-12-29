import { expect } from 'vitest';
import type { LightMyRequestResponse } from 'fastify';
import type { TestApp } from '../support/app.js';

export const PW = 'correct-horse-1';
export const ADMIN_PERMS = ['user.manage', 'role.manage', 'location.manage'];

/** A client with its own block of source addresses, so login rate limits never collide. */
export function client(t: TestApp, block: number) {
  let n = 0;
  const nextIp = () => `10.${block}.0.${++n}`;

  async function login(loginName: string, password = PW) {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { loginName, password },
      remoteAddress: nextIp(),
    });
    expect(res.statusCode).toBe(200);
    return {
      res,
      token: res.json<{ accessToken: string }>().accessToken,
      cookie: /ge_rt=([^;]+)/.exec(String(res.headers['set-cookie']))?.[1] ?? '',
    };
  }

  function call(
    method: 'GET' | 'POST' | 'PATCH',
    url: string,
    token: string,
    payload?: unknown,
  ): Promise<LightMyRequestResponse> {
    return t.app.inject({
      method,
      url: `/api/v1${url}`,
      headers: { authorization: `Bearer ${token}` },
      ...(payload === undefined ? {} : { payload: payload as object }),
    });
  }

  return { login, call, nextIp };
}

export interface SeededTenant {
  tenantId: string;
  locationId: string;
  adminRoleId: string;
  admins: { loginName: string; userId: string; membershipId: string }[];
}

/** A tenant with one location, a protected admin role and `adminCount` admin users. */
export async function seedTenant(
  t: TestApp,
  prefix: string,
  opts: { timeZone?: string; adminCount?: number } = {},
): Promise<SeededTenant> {
  const tenantId = await t.seed.tenant(`${prefix} tenant`);
  const locationId = await t.seed.location(tenantId, `${prefix} location`, {
    timeZone: opts.timeZone ?? 'Europe/Istanbul',
  });
  const admins: SeededTenant['admins'] = [];
  let adminRoleId = '';
  for (let i = 1; i <= (opts.adminCount ?? 1); i++) {
    const loginName = `${prefix}-admin${i}`;
    const userId = await t.seed.user(loginName, PW);
    const membershipId = await t.seed.membership(tenantId, userId, `${prefix} admin ${i}`, {
      locationIds: [locationId],
    });
    if (i === 1) {
      adminRoleId = await t.seed.role(tenantId, membershipId, 'Admin', ADMIN_PERMS, {
        protectedAdmin: true,
      });
    } else {
      await t.seed.query(
        'insert into membership_role (tenant_id, membership_id, role_id) values ($1, $2, $3)',
        [tenantId, membershipId, adminRoleId],
      );
    }
    admins.push({ loginName, userId, membershipId });
  }
  return { tenantId, locationId, adminRoleId, admins };
}
