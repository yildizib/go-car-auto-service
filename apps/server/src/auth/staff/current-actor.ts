import { createParamDecorator, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { PermissionKey } from '@ge/contracts';
import type { FastifyRequest } from 'fastify';
import type { Tx as Transaction } from '../../db/tx/tx-runner.js';
import type { Authenticated } from './auth.service.js';

export interface Actor {
  userId: string;
  sessionId: string;
  tenantId: string;
  membershipId: string;
  /** Null unless the token's location is still assigned and active. */
  activeLocationId: string | null;
  permissions: ReadonlySet<PermissionKey>;
}

export interface StaffRequestState {
  auth: Authenticated;
  actor?: Actor;
  tx?: Transaction;
}

declare module 'fastify' {
  interface FastifyRequest {
    staff?: StaffRequestState;
  }
}

function state(ctx: ExecutionContext): StaffRequestState {
  const staff = ctx.switchToHttp().getRequest<FastifyRequest>().staff;
  if (!staff) throw new UnauthorizedException({ code: 'unauthorized' });
  return staff;
}

/** The verified identity of a route that allows calls without a tenant. */
export const CurrentAuth = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Authenticated => state(ctx).auth,
);

/** The tenant-scoped actor the guard built for this request. */
export const CurrentActor = createParamDecorator((_: unknown, ctx: ExecutionContext): Actor => {
  const { actor } = state(ctx);
  if (!actor) throw new UnauthorizedException({ code: 'unauthorized' });
  return actor;
});

/** The request's tenant transaction, opened by `TenantTxInterceptor`. */
export const Tx = createParamDecorator((_: unknown, ctx: ExecutionContext): Transaction => {
  const { tx } = state(ctx);
  if (!tx) throw new UnauthorizedException({ code: 'unauthorized' });
  return tx;
});
