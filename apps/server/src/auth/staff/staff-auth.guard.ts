import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey } from '@ge/contracts';
import { and, eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { requestIdOf } from '../../common/request-id.js';
import { tenant, tenantMembership } from '../../db/schema/index.js';
import { TxRunner } from '../../db/tx/tx-runner.js';
import { StaffAuthService } from './auth.service.js';
import type { Actor } from './current-actor.js';
import {
  ALLOW_PENDING_PASSWORD_KEY,
  ALLOW_WITHOUT_TENANT_KEY,
  PERMISSIONS_KEY,
  PLATFORM_ROUTE_KEY,
  PUBLIC_KEY,
  REQUIRE_LOCATION_KEY,
} from './permissions.decorator.js';
import { SessionViewService } from './session-view.service.js';

const unauthorized = () => new UnauthorizedException({ code: 'unauthorized' });

/**
 * Global guard for every staff route. All state is checked against the database on each
 * request, so deactivations and permission changes apply to tokens that are already issued.
 */
@Injectable()
export class StaffAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: StaffAuthService,
    private readonly views: SessionViewService,
    private readonly txRunner: TxRunner,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const flag = (key: string) =>
      this.reflector.getAllAndOverride<boolean | undefined>(key, [
        ctx.getHandler(),
        ctx.getClass(),
      ]) === true;
    if (flag(PUBLIC_KEY) || flag(PLATFORM_ROUTE_KEY)) return true;

    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    const requestId = requestIdOf(req);
    const auth = await this.auth.authenticate(requestId, req.headers.authorization);
    req.staff = { auth };

    if (
      (auth.claims.pwd === true || auth.user.mustChangePassword) &&
      !flag(ALLOW_PENDING_PASSWORD_KEY)
    ) {
      throw new ForbiddenException({ code: 'password_change_required' });
    }
    if (flag(ALLOW_WITHOUT_TENANT_KEY)) return true;

    const { tid, mid, lid } = auth.claims;
    if (!tid || !mid) throw new ForbiddenException({ code: 'tenant_required' });

    const required =
      this.reflector.getAllAndOverride<PermissionKey[] | undefined>(PERMISSIONS_KEY, [
        ctx.getHandler(),
        ctx.getClass(),
      ]) ?? [];

    const checked = await this.txRunner.tenant(
      { tenantId: tid, userId: auth.user.id, requestId },
      async (tx) => {
        const [row] = await tx
          .select({ membershipStatus: tenantMembership.status, tenantStatus: tenant.status })
          .from(tenantMembership)
          .innerJoin(tenant, eq(tenant.id, tenantMembership.tenantId))
          .where(
            and(
              eq(tenantMembership.id, mid),
              eq(tenantMembership.tenantId, tid),
              eq(tenantMembership.userId, auth.user.id),
            ),
          );
        if (row?.membershipStatus !== 'active' || row.tenantStatus !== 'active') return null;
        return {
          permissions: await this.views.permissions(tx, mid),
          locationState: lid ? await this.views.locationState(tx, mid, lid) : null,
        };
      },
    );
    if (!checked) throw unauthorized();

    const permissions = new Set(checked.permissions);
    const missing = required.filter((key) => !permissions.has(key));
    if (missing.length > 0) throw new ForbiddenException({ code: 'forbidden', missing });

    if (flag(REQUIRE_LOCATION_KEY)) {
      if (checked.locationState === 'unassigned') {
        throw new ForbiddenException({ code: 'location_not_assigned' });
      }
      if (checked.locationState !== 'active') {
        throw new ConflictException({ code: 'location_inactive' });
      }
    }

    const actor: Actor = {
      userId: auth.user.id,
      sessionId: auth.session.id,
      tenantId: tid,
      membershipId: mid,
      activeLocationId: checked.locationState === 'active' ? (lid ?? null) : null,
      permissions,
    };
    req.staff.actor = actor;
    return true;
  }
}
