import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { RouteConfig } from '@nestjs/platform-fastify';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AuthResponseSchema,
  ErrorResponseSchema,
  LoginRequestSchema,
  PasswordChangeRequestSchema,
  SelectLocationRequestSchema,
  SelectTenantRequestSchema,
  SessionViewSchema,
  type AuthResponse,
  type SessionView,
} from '@ge/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { createZodDto } from 'nestjs-zod';
import { Inject } from '@nestjs/common';
import { requestIdOf } from '../../common/request-id.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { CurrentAuth } from './current-actor.js';
import { AllowPendingPassword, AllowWithoutTenant, Public } from './permissions.decorator.js';
import {
  STAFF_REFRESH_TTL_MS,
  StaffAuthService,
  type Authenticated,
  type Issued,
} from './auth.service.js';
import { authRateLimitMax } from '../../common/auth-rate-limit.js';

export const STAFF_REFRESH_COOKIE = 'ge_rt';
const COOKIE_PATH = '/api/v1/auth';

class LoginDto extends createZodDto(LoginRequestSchema) {}
class PasswordChangeDto extends createZodDto(PasswordChangeRequestSchema) {}
class SelectTenantDto extends createZodDto(SelectTenantRequestSchema) {}
class SelectLocationDto extends createZodDto(SelectLocationRequestSchema) {}
class AuthResponseDto extends createZodDto(AuthResponseSchema) {}
class SessionViewDto extends createZodDto(SessionViewSchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('auth')
@AllowPendingPassword()
@AllowWithoutTenant()
@Controller('auth')
export class StaffAuthController {
  constructor(
    private readonly auth: StaffAuthService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post('login')
  @Public()
  @HttpCode(200)
  @RouteConfig({ rateLimit: { max: authRateLimitMax(), timeWindow: '1 minute' } })
  @ApiOperation({ operationId: 'login', summary: 'Sign in with a login name and password' })
  @ApiResponse({ status: 200, type: AuthResponseDto })
  @ApiResponse({ status: 401, type: ErrorDto, description: 'invalid_credentials' })
  @ApiResponse({ status: 429, type: ErrorDto, description: 'Too many attempts' })
  async login(
    @Body() body: LoginDto,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<AuthResponse> {
    return this.respond(reply, await this.auth.login(requestIdOf(req), body));
  }

  @Post('refresh')
  @Public()
  @HttpCode(200)
  @RouteConfig({ rateLimit: { max: authRateLimitMax(), timeWindow: '1 minute' } })
  @ApiOperation({ operationId: 'refreshSession', summary: 'Rotate the refresh cookie' })
  @ApiResponse({ status: 200, type: AuthResponseDto })
  @ApiResponse({ status: 401, type: ErrorDto })
  @ApiResponse({ status: 429, type: ErrorDto, description: 'Too many attempts' })
  async refresh(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<AuthResponse> {
    try {
      return this.respond(
        reply,
        await this.auth.refresh(requestIdOf(req), req.cookies[STAFF_REFRESH_COOKIE]),
      );
    } catch (error) {
      this.clearCookie(reply);
      throw error;
    }
  }

  @Post('logout')
  @Public()
  @HttpCode(204)
  @ApiOperation({ operationId: 'logout', summary: 'Revoke the session and clear the cookie' })
  @ApiResponse({ status: 204 })
  async logout(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    await this.auth.logout(requestIdOf(req), req.cookies[STAFF_REFRESH_COOKIE]);
    this.clearCookie(reply);
  }

  @Post('password')
  @HttpCode(200)
  @ApiOperation({ operationId: 'changePassword', summary: 'Change the signed-in user password' })
  @ApiResponse({ status: 200, type: AuthResponseDto })
  @ApiResponse({ status: 401, type: ErrorDto })
  async changePassword(
    @Body() body: PasswordChangeDto,
    @CurrentAuth() auth: Authenticated,
    @Req() req: FastifyRequest,
  ): Promise<AuthResponse> {
    const { accessToken, session } = await this.auth.changePassword(requestIdOf(req), auth, body);
    return { accessToken, session };
  }

  @Post('session/tenant')
  @HttpCode(200)
  @ApiOperation({ operationId: 'selectTenant', summary: 'Choose the tenant to work in' })
  @ApiResponse({ status: 200, type: AuthResponseDto })
  @ApiResponse({ status: 404, type: ErrorDto, description: 'tenant_not_found' })
  async selectTenant(
    @Body() body: SelectTenantDto,
    @CurrentAuth() auth: Authenticated,
    @Req() req: FastifyRequest,
  ): Promise<AuthResponse> {
    const { accessToken, session } = await this.auth.selectTenant(
      requestIdOf(req),
      auth,
      body.tenantId,
    );
    return { accessToken, session };
  }

  @Post('session/location')
  @HttpCode(200)
  @ApiOperation({ operationId: 'selectLocation', summary: 'Choose the active location' })
  @ApiResponse({ status: 200, type: AuthResponseDto })
  @ApiResponse({ status: 403, type: ErrorDto, description: 'location_not_assigned' })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'location_inactive' })
  async selectLocation(
    @Body() body: SelectLocationDto,
    @CurrentAuth() auth: Authenticated,
    @Req() req: FastifyRequest,
  ): Promise<AuthResponse> {
    const { accessToken, session } = await this.auth.selectLocation(
      requestIdOf(req),
      auth,
      body.locationId,
    );
    return { accessToken, session };
  }

  @Get('me')
  @ApiOperation({ operationId: 'getMe', summary: 'The signed-in user session view' })
  @ApiResponse({ status: 200, type: SessionViewDto })
  @ApiResponse({ status: 401, type: ErrorDto })
  async me(@CurrentAuth() auth: Authenticated, @Req() req: FastifyRequest): Promise<SessionView> {
    return this.auth.me(requestIdOf(req), auth);
  }

  private respond(reply: FastifyReply, issued: Issued): AuthResponse {
    if (issued.refreshToken) {
      void reply.setCookie(STAFF_REFRESH_COOKIE, issued.refreshToken, {
        httpOnly: true,
        sameSite: 'strict',
        secure: this.env.COOKIE_SECURE,
        path: COOKIE_PATH,
        maxAge: STAFF_REFRESH_TTL_MS / 1000,
      });
    }
    return { accessToken: issued.accessToken, session: issued.session };
  }

  private clearCookie(reply: FastifyReply): void {
    void reply.clearCookie(STAFF_REFRESH_COOKIE, {
      httpOnly: true,
      sameSite: 'strict',
      secure: this.env.COOKIE_SECURE,
      path: COOKIE_PATH,
    });
  }
}
