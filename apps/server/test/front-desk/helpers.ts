import { expect } from 'vitest';
import type { LightMyRequestResponse } from 'fastify';
import type { TestApp } from '../support/app.js';

export const PW = 'correct-horse-1';
export const RECEPTION_PERMS = [
  'appointment.read',
  'appointment.create',
  'appointment.update',
  'appointment.cancel',
  'customer.read',
  'customer.create',
  'customer.update',
  'vehicle.read',
  'vehicle.create',
  'vehicle.update_open',
  'visit.read',
  'visit.create',
  'history.read',
];
export const READ_ONLY_PERMS = ['visit.read'];

export interface FrontDeskTenant {
  tenantId: string;
  l1: string;
  l2: string;
  reception: { loginName: string; membershipId: string; userId: string };
  /** Reception assigned to location 1 only. */
  receptionL1: { loginName: string; membershipId: string };
  readOnly: { loginName: string };
}

/** A tenant with two locations, a reception user for both, one for L1 only, and a read-only user. */
export async function seedFrontDesk(t: TestApp, prefix: string): Promise<FrontDeskTenant> {
  const tenantId = await t.seed.tenant(`${prefix} tenant`);
  const l1 = await t.seed.location(tenantId, `${prefix} L1`);
  const l2 = await t.seed.location(tenantId, `${prefix} L2`, { timeZone: 'Europe/Madrid' });
  const make = async (name: string, perms: string[], locations: string[]) => {
    const loginName = `${prefix}-${name}`;
    const userId = await t.seed.user(loginName, PW);
    const membershipId = await t.seed.membership(tenantId, userId, name, {
      locationIds: locations,
    });
    await t.seed.role(tenantId, membershipId, `${name} role`, perms);
    return { loginName, userId, membershipId };
  };
  const reception = await make('reception', RECEPTION_PERMS, [l1, l2]);
  const receptionL1 = await make('reception-l1', RECEPTION_PERMS, [l1]);
  const readOnly = await make('readonly', READ_ONLY_PERMS, [l1]);
  return { tenantId, l1, l2, reception, receptionL1, readOnly };
}

/** A client with its own block of source addresses, so login rate limits never collide. */
export function frontDeskClient(t: TestApp, block: number) {
  let n = 0;
  const nextIp = () => `10.${block}.0.${++n}`;

  /** Logs in and selects the given active location. */
  async function tokenAt(loginName: string, locationId: string): Promise<string> {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { loginName, password: PW },
      remoteAddress: nextIp(),
    });
    expect(res.statusCode).toBe(200);
    const token = res.json<{ accessToken: string }>().accessToken;
    const sel = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/session/location',
      headers: { authorization: `Bearer ${token}` },
      payload: { locationId },
    });
    expect(sel.statusCode).toBe(200);
    return sel.json<{ accessToken: string }>().accessToken;
  }

  function call(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT',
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

  return { tokenAt, call };
}
