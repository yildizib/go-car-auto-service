import { Catch, ForbiddenException, Logger, type ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { AuditWriter } from '../../audit/audit.writer.js';
import { requestIdOf } from '../../common/request-id.js';
import { TxRunner } from '../../db/tx/tx-runner.js';

/** 403 codes that mean "this person may not do this", as opposed to a business rule. */
const ACCESS_CODES = new Set(['forbidden', 'location_not_assigned', 'wrong_location']);

/**
 * Writes an `access.denied` audit row for every refused access of an authenticated tenant user.
 * The row is written in its own transaction: the handler's transaction has rolled back by now, and
 * a denial must survive that. The response is never changed, and a failure to log never hides it.
 */
@Catch(ForbiddenException)
export class AccessDeniedFilter extends BaseExceptionFilter {
  private readonly log = new Logger(AccessDeniedFilter.name);

  constructor(
    private readonly audit: AuditWriter,
    private readonly txRunner: TxRunner,
  ) {
    super();
  }

  // eslint-disable-next-line @typescript-eslint/no-misused-promises -- Nest awaits filter results; the audit row must exist before the response
  override async catch(exception: ForbiddenException, host: ArgumentsHost): Promise<void> {
    const req = host.switchToHttp().getRequest<FastifyRequest>();
    const body = exception.getResponse();
    const code =
      typeof body === 'object' && body !== null ? (body as { code?: unknown }).code : null;
    const claims = req.staff?.auth.claims;
    if (typeof code === 'string' && ACCESS_CODES.has(code) && claims?.tid && req.staff) {
      const missing = (body as { missing?: unknown }).missing;
      try {
        await this.txRunner.tenant(
          { tenantId: claims.tid, userId: req.staff.auth.user.id, requestId: requestIdOf(req) },
          (tx) =>
            this.audit.write(tx, {
              action: 'access.denied',
              tenantId: claims.tid ?? null,
              actorUserId: req.staff!.auth.user.id,
              locationId: claims.lid ?? null,
              after: {
                code,
                ...(Array.isArray(missing) ? { missing } : {}),
                method: req.method,
                route: req.routeOptions?.url ?? req.url.split('?')[0],
              },
            }),
        );
      } catch (error) {
        this.log.error(`could not record access.denied: ${String(error)}`);
      }
    }
    super.catch(exception, host);
  }
}
