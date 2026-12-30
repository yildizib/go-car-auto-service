import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { RouteConfig } from '@nestjs/platform-fastify';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  ErrorResponseSchema,
  PlatformAdminViewSchema,
  PlatformChallengeResponseSchema,
  PlatformLoginRequestSchema,
  PlatformSessionResponseSchema,
  PlatformTotpRequestSchema,
  type PlatformAdminView,
  type PlatformChallengeResponse,
  type PlatformSessionResponse,
} from '@ge/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { createZodDto } from 'nestjs-zod';
import { Public, PlatformRoute } from '../../auth/staff/permissions.decorator.js';
import { requestIdOf } from '../../common/request-id.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { CurrentPlatformAdmin } from './platform-auth.guard.js';
import {
  PLATFORM_REFRESH_TTL_MS,
  PlatformAuthService,
  type PlatformAuthenticated,
  type PlatformIssued,
} from './platform-auth.service.js';
import { authRateLimitMax } from '../../common/auth-rate-limit.js';

export const PLATFORM_REFRESH_COOKIE = 'ge_prt';
const COOKIE_PATH = '/api/v1/platform/auth';

class PlatformLoginDto extends createZodDto(PlatformLoginRequestSchema) {}
class PlatformTotpDto extends createZodDto(PlatformTotpRequestSchema) {}
class PlatformChallengeDto extends createZodDto(PlatformChallengeResponseSchema) {}
class PlatformSessionDto extends createZodDto(PlatformSessionResponseSchema) {}
class PlatformAdminDto extends createZodDto(PlatformAdminViewSchema) {}
class PlatformErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('platform-auth')
@PlatformRoute()
@Controller('platform/auth')
export class PlatformAuthController {
  constructor(
    private readonly auth: PlatformAuthService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post('login')
  @Public()
  @HttpCode(200)
  @RouteConfig({ rateLimit: { max: authRateLimitMax(), timeWindow: '1 minute' } })
  @ApiOperation({ operationId: 'platformLogin', summary: 'Password step of platform sign-in' })
  @ApiResponse({ status: 200, type: PlatformChallengeDto })
  @ApiResponse({ status: 401, type: PlatformErrorDto, description: 'invalid_credentials' })
  @ApiResponse({ status: 429, type: PlatformErrorDto, description: 'Too many attempts' })
  async login(
    @Body() body: PlatformLoginDto,
    @Req() req: FastifyRequest,
  ): Promise<PlatformChallengeResponse> {
    return {
      challengeToken: await this.auth.login(requestIdOf(req), body.loginName, body.password),
    };
  }

  @Post('totp')
  @Public()
  @HttpCode(200)
  @RouteConfig({ rateLimit: { max: authRateLimitMax(), timeWindow: '1 minute' } })
  @ApiOperation({ operationId: 'platformTotp', summary: 'TOTP step of platform sign-in' })
  @ApiResponse({ status: 200, type: PlatformSessionDto })
  @ApiResponse({ status: 401, type: PlatformErrorDto, description: 'invalid_credentials' })
  @ApiResponse({ status: 429, type: PlatformErrorDto, description: 'Too many attempts' })
  async totp(
    @Body() body: PlatformTotpDto,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<PlatformSessionResponse> {
    return this.respond(
      reply,
      await this.auth.completeTotp(requestIdOf(req), body.challengeToken, body.code),
    );
  }

  @Post('refresh')
  @Public()
  @HttpCode(200)
  @RouteConfig({ rateLimit: { max: authRateLimitMax(), timeWindow: '1 minute' } })
  @ApiOperation({ operationId: 'platformRefresh', summary: 'Rotate the platform refresh cookie' })
  @ApiResponse({ status: 200, type: PlatformSessionDto })
  @ApiResponse({ status: 401, type: PlatformErrorDto })
  @ApiResponse({ status: 429, type: PlatformErrorDto, description: 'Too many attempts' })
  async refresh(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<PlatformSessionResponse> {
    try {
      return this.respond(
        reply,
        await this.auth.refresh(requestIdOf(req), req.cookies[PLATFORM_REFRESH_COOKIE]),
      );
    } catch (error) {
      this.clearCookie(reply);
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ operationId: 'platformLogout', summary: 'End the platform session' })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 401, type: PlatformErrorDto })
  async logout(
    @CurrentPlatformAdmin() admin: PlatformAuthenticated,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    await this.auth.logout(requestIdOf(req), admin);
    this.clearCookie(reply);
  }

  @Get('me')
  @ApiOperation({ operationId: 'platformMe', summary: 'The signed-in platform admin' })
  @ApiResponse({ status: 200, type: PlatformAdminDto })
  @ApiResponse({ status: 401, type: PlatformErrorDto })
  me(@CurrentPlatformAdmin() admin: PlatformAuthenticated): PlatformAdminView {
    return this.auth.view(admin);
  }

  private respond(reply: FastifyReply, issued: PlatformIssued): PlatformSessionResponse {
    if (issued.refreshToken) {
      void reply.setCookie(PLATFORM_REFRESH_COOKIE, issued.refreshToken, {
        httpOnly: true,
        sameSite: 'strict',
        secure: this.env.COOKIE_SECURE,
        path: COOKIE_PATH,
        maxAge: PLATFORM_REFRESH_TTL_MS / 1000,
      });
    }
    return { accessToken: issued.accessToken, admin: issued.admin };
  }

  private clearCookie(reply: FastifyReply): void {
    void reply.clearCookie(PLATFORM_REFRESH_COOKIE, {
      httpOnly: true,
      sameSite: 'strict',
      secure: this.env.COOKIE_SECURE,
      path: COOKIE_PATH,
    });
  }
}
