import {
  createParamDecorator,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { requestIdOf } from '../../common/request-id.js';
import { PLATFORM_ROUTE_KEY, PUBLIC_KEY } from '../../auth/staff/permissions.decorator.js';
import { PlatformAuthService, type PlatformAuthenticated } from './platform-auth.service.js';

declare module 'fastify' {
  interface FastifyRequest {
    platform?: PlatformAuthenticated;
  }
}

/**
 * Global guard for routes marked `@PlatformRoute()`; the staff guard skips those. A platform
 * route is guarded unless it is also `@Public()` (login, totp, refresh), so a new platform
 * controller cannot ship unauthenticated by forgetting to opt in.
 */
@Injectable()
export class PlatformAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: PlatformAuthService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const flag = (key: string) =>
      this.reflector.getAllAndOverride<boolean | undefined>(key, [
        ctx.getHandler(),
        ctx.getClass(),
      ]) === true;
    if (!flag(PLATFORM_ROUTE_KEY) || flag(PUBLIC_KEY)) return true;
    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    req.platform = await this.auth.authenticate(requestIdOf(req), req.headers.authorization);
    return true;
  }
}

/** The verified platform admin of a guarded platform route. */
export const CurrentPlatformAdmin = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): PlatformAuthenticated => {
    const platform = ctx.switchToHttp().getRequest<FastifyRequest>().platform;
    if (!platform) throw new UnauthorizedException({ code: 'unauthorized' });
    return platform;
  },
);
