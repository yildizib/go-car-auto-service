import { expect } from 'vitest';
import type { LightMyRequestResponse } from 'fastify';
import type { TestApp } from '../support/app.js';

export const PW = 'correct-horse-1';

export interface ServiceWorkTenant {
  tenantId: string;
  locationId: string;
  admin: { loginName: string; membershipId: string };
  /** Holds only `visit.read`. */
  reception: { loginName: string; membershipId: string };
  /** Holds `visit.read` plus every Work key, at the first location. */
  technician: { loginName: string; membershipId: string };
  /** Holds `visit.read`, `visit.close` and `visit.cancel` at the first location. */
  chief: { loginName: string; membershipId: string };
  /** Holds `visit.read` and `visit.close` only. */
  closeOnly: { loginName: string; membershipId: string };
  /** Same keys as `chief`, but only at the second location. */
  otherChief: { loginName: string; membershipId: string };
  /** A second location of the same tenant. */
  otherLocationId: string;
  /** Holds the same keys as `technician`, but only at the second location. */
  otherSite: { loginName: string; membershipId: string };
}

export const WORK_PERMISSIONS = [
  'visit.read',
  'checklist.apply',
  'checklist.update',
  'operation.create',
  'operation.update_open',
  'operation.void_open',
  'media.add',
  'media.void_open',
  'history.read',
];

/** A tenant with one location, a template admin (`template.manage`) and a reception user (`visit.read`). */
export async function seedServiceWork(t: TestApp, prefix: string): Promise<ServiceWorkTenant> {
  const tenantId = await t.seed.tenant(`${prefix} tenant`);
  const locationId = await t.seed.location(tenantId, `${prefix} L1`);
  const otherLocationId = await t.seed.location(tenantId, `${prefix} L2`);
  const make = async (name: string, perms: string[], locationIds = [locationId]) => {
    const loginName = `${prefix}-${name}`;
    const userId = await t.seed.user(loginName, PW);
    const membershipId = await t.seed.membership(tenantId, userId, name, {
      locationIds,
    });
    await t.seed.role(tenantId, membershipId, `${name} role`, perms);
    return { loginName, membershipId };
  };
  return {
    tenantId,
    locationId,
    admin: await make('admin', ['template.manage']),
    reception: await make('reception', ['visit.read']),
    technician: await make('technician', WORK_PERMISSIONS),
    chief: await make('chief', ['visit.read', 'visit.close', 'visit.cancel']),
    closeOnly: await make('closeonly', ['visit.read', 'visit.close']),
    otherChief: await make(
      'otherchief',
      ['visit.read', 'visit.close', 'visit.cancel'],
      [otherLocationId],
    ),
    otherLocationId,
    otherSite: await make('othersite', WORK_PERMISSIONS, [otherLocationId]),
  };
}

/** A client with its own block of source addresses, so login rate limits never collide. */
export function serviceWorkClient(t: TestApp, block: number) {
  let n = 0;
  const nextIp = () => `10.${block}.0.${++n}`;

  async function token(loginName: string): Promise<string> {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { loginName, password: PW },
      remoteAddress: nextIp(),
    });
    expect(res.statusCode).toBe(200);
    return res.json<{ accessToken: string }>().accessToken;
  }

  function call(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    bearer: string | null,
    payload?: unknown,
  ): Promise<LightMyRequestResponse> {
    return t.app.inject({
      method,
      url: `/api/v1${url}`,
      ...(bearer ? { headers: { authorization: `Bearer ${bearer}` } } : {}),
      ...(payload === undefined ? {} : { payload: payload as object }),
    });
  }

  return { token, call };
}
