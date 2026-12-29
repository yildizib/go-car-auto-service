import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { from, lastValueFrom, type Observable } from 'rxjs';
import type { FastifyRequest } from 'fastify';
import { requestIdOf } from '../../common/request-id.js';
import { TxRunner } from '../../db/tx/tx-runner.js';

/**
 * Runs the handler of a tenant-scoped request inside one RLS-scoped transaction. An exception
 * thrown by the handler rolls it back. Guards run before interceptors, so the guard has already
 * decided who the actor is; this only provides the connection the handler's queries share.
 */
@Injectable()
export class TenantTxInterceptor implements NestInterceptor {
  constructor(private readonly txRunner: TxRunner) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    const actor = req.staff?.actor;
    if (!req.staff || !actor) return next.handle();
    const state = req.staff;
    return from(
      this.txRunner.tenant(
        { tenantId: actor.tenantId, userId: actor.userId, requestId: requestIdOf(req) },
        async (tx) => {
          state.tx = tx;
          return (await lastValueFrom(next.handle(), { defaultValue: undefined })) as unknown;
        },
      ),
    );
  }
}
