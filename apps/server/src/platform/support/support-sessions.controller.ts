import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  ErrorResponseSchema,
  StartSupportSessionRequestSchema,
  SupportSessionSchema,
  type SupportSession,
} from '@ge/contracts';
import type { FastifyRequest } from 'fastify';
import { createZodDto } from 'nestjs-zod';
import { PlatformRoute } from '../../auth/staff/permissions.decorator.js';
import { requestIdOf } from '../../common/request-id.js';
import { CurrentPlatformAdmin } from '../auth/platform-auth.guard.js';
import type { PlatformAuthenticated } from '../auth/platform-auth.service.js';
import { SupportSessionsService } from './support-sessions.service.js';

class StartSupportSessionDto extends createZodDto(StartSupportSessionRequestSchema) {}
class SupportSessionDto extends createZodDto(SupportSessionSchema) {}
class SupportErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('platform-support')
@PlatformRoute()
@Controller('platform/support/sessions')
export class SupportSessionsController {
  constructor(private readonly sessions: SupportSessionsService) {}

  @Post()
  @HttpCode(201)
  @ApiOperation({
    operationId: 'startSupportSession',
    summary: 'Open a time-boxed, read-only support session for one tenant',
  })
  @ApiResponse({ status: 201, type: SupportSessionDto })
  @ApiResponse({ status: 401, type: SupportErrorDto })
  @ApiResponse({ status: 404, type: SupportErrorDto })
  @ApiResponse({ status: 409, type: SupportErrorDto, description: 'too_many_sessions' })
  start(
    @Body() body: StartSupportSessionDto,
    @CurrentPlatformAdmin() admin: PlatformAuthenticated,
    @Req() req: FastifyRequest,
  ): Promise<SupportSession> {
    return this.sessions.start(requestIdOf(req), admin.user.id, body);
  }

  @Get()
  @ApiOperation({ operationId: 'listSupportSessions', summary: "The caller's support sessions" })
  @ApiResponse({ status: 200, type: [SupportSessionDto] })
  @ApiResponse({ status: 401, type: SupportErrorDto })
  list(
    @CurrentPlatformAdmin() admin: PlatformAuthenticated,
    @Req() req: FastifyRequest,
  ): Promise<SupportSession[]> {
    return this.sessions.list(requestIdOf(req), admin.user.id);
  }

  @Post(':id/end')
  @HttpCode(200)
  @ApiOperation({ operationId: 'endSupportSession', summary: 'End a support session (idempotent)' })
  @ApiResponse({ status: 200, type: SupportSessionDto })
  @ApiResponse({ status: 401, type: SupportErrorDto })
  @ApiResponse({ status: 404, type: SupportErrorDto })
  end(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPlatformAdmin() admin: PlatformAuthenticated,
    @Req() req: FastifyRequest,
  ): Promise<SupportSession> {
    return this.sessions.end(requestIdOf(req), admin.user.id, id);
  }
}
