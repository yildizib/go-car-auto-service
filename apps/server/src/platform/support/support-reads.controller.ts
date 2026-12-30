import { Controller, Get, Param, ParseUUIDPipe, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AuditEventViewSchema,
  AuditListQuerySchema,
  AuditListResponseSchema,
  ErrorResponseSchema,
  ListVisitsQuerySchema,
  LocationViewSchema,
  TenantSummarySchema,
  UserViewSchema,
  VisitDetailViewSchema,
  VisitViewSchema,
  type AuditEventView,
  type AuditListResponse,
  type LocationView,
  type TenantSummary,
  type UserView,
  type VisitDetailView,
  type VisitView,
} from '@ge/contracts';
import type { FastifyRequest } from 'fastify';
import { createZodDto } from 'nestjs-zod';
import { AuditViewService } from '../../audit/audit-view.service.js';
import { VisitsService } from '../../front-desk/visits/visits.service.js';
import { PlatformRoute } from '../../auth/staff/permissions.decorator.js';
import { requestIdOf } from '../../common/request-id.js';
import { LocationsService } from '../../tenant-admin/locations/locations.service.js';
import { UsersService } from '../../tenant-admin/users/users.service.js';
import { CurrentPlatformAdmin } from '../auth/platform-auth.guard.js';
import type { PlatformAuthenticated } from '../auth/platform-auth.service.js';
import { TenantsService } from '../tenants/tenants.service.js';
import { SupportReadService } from './support-read.service.js';

class TenantSummaryDto extends createZodDto(TenantSummarySchema) {}
class LocationViewDto extends createZodDto(LocationViewSchema) {}
class UserViewDto extends createZodDto(UserViewSchema) {}
class VisitViewDto extends createZodDto(VisitViewSchema) {}
class VisitDetailViewDto extends createZodDto(VisitDetailViewSchema) {}
class AuditListResponseDto extends createZodDto(AuditListResponseSchema) {}
class AuditEventViewDto extends createZodDto(AuditEventViewSchema) {}
class ListVisitsDto extends createZodDto(ListVisitsQuerySchema) {}
class AuditListDto extends createZodDto(AuditListQuerySchema) {}
class SupportErrorDto extends createZodDto(ErrorResponseSchema) {}

const FORBIDDEN = 'support_session_inactive: ended, expired or not yours (identical body)';

/**
 * Read-only views of one tenant, reached through an active support session. GET only, metadata
 * only. Every handler goes through `SupportReadService.read`, which audits and locks the
 * transaction to read-only before the existing tenant read service runs.
 */
@ApiTags('platform-support')
@PlatformRoute()
@Controller('platform/support/sessions/:sessionId')
export class SupportReadsController {
  constructor(
    private readonly gate: SupportReadService,
    private readonly tenants: TenantsService,
    private readonly locations: LocationsService,
    private readonly users: UsersService,
    private readonly visits: VisitsService,
    private readonly audit: AuditViewService,
  ) {}

  @Get('tenant')
  @ApiOperation({ operationId: 'getSupportTenant', summary: 'Tenant summary' })
  @ApiResponse({ status: 200, type: TenantSummaryDto })
  @ApiResponse({ status: 403, type: SupportErrorDto, description: FORBIDDEN })
  tenant(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @CurrentPlatformAdmin() admin: PlatformAuthenticated,
    @Req() req: FastifyRequest,
  ): Promise<TenantSummary> {
    return this.gate.read(requestIdOf(req), admin.user.id, sessionId, 'tenant', {}, (tx, actor) =>
      this.tenants.summaryOf(tx, actor.tenantId),
    );
  }

  @Get('locations')
  @ApiOperation({ operationId: 'listSupportLocations', summary: 'Tenant locations' })
  @ApiResponse({ status: 200, type: [LocationViewDto] })
  @ApiResponse({ status: 403, type: SupportErrorDto, description: FORBIDDEN })
  locationList(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @CurrentPlatformAdmin() admin: PlatformAuthenticated,
    @Req() req: FastifyRequest,
  ): Promise<LocationView[]> {
    return this.gate.read(
      requestIdOf(req),
      admin.user.id,
      sessionId,
      'locations',
      {},
      (tx, actor) => this.locations.list(tx, actor),
    );
  }

  @Get('users')
  @ApiOperation({ operationId: 'listSupportUsers', summary: 'Tenant users' })
  @ApiResponse({ status: 200, type: [UserViewDto] })
  @ApiResponse({ status: 403, type: SupportErrorDto, description: FORBIDDEN })
  userList(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @CurrentPlatformAdmin() admin: PlatformAuthenticated,
    @Req() req: FastifyRequest,
  ): Promise<UserView[]> {
    return this.gate.read(requestIdOf(req), admin.user.id, sessionId, 'users', {}, (tx, actor) =>
      this.users.list(tx, actor),
    );
  }

  @Get('visits')
  @ApiOperation({ operationId: 'listSupportVisits', summary: 'Tenant visits in a range' })
  @ApiResponse({ status: 200, type: [VisitViewDto] })
  @ApiResponse({ status: 403, type: SupportErrorDto, description: FORBIDDEN })
  visitList(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query() query: ListVisitsDto,
    @CurrentPlatformAdmin() admin: PlatformAuthenticated,
    @Req() req: FastifyRequest,
  ): Promise<VisitView[]> {
    return this.gate.read(
      requestIdOf(req),
      admin.user.id,
      sessionId,
      'visits',
      query,
      (tx, actor) => this.visits.list(tx, actor, query),
    );
  }

  @Get('visits/:id')
  @ApiOperation({ operationId: 'getSupportVisit', summary: 'One visit with its timeline' })
  @ApiResponse({ status: 200, type: VisitDetailViewDto })
  @ApiResponse({ status: 403, type: SupportErrorDto, description: FORBIDDEN })
  @ApiResponse({ status: 404, type: SupportErrorDto })
  visit(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPlatformAdmin() admin: PlatformAuthenticated,
    @Req() req: FastifyRequest,
  ): Promise<VisitDetailView> {
    return this.gate.read(
      requestIdOf(req),
      admin.user.id,
      sessionId,
      'visit',
      { visitId: id },
      (tx, actor) => this.visits.get(tx, actor, id),
    );
  }

  @Get('audit')
  @ApiOperation({ operationId: 'listSupportAudit', summary: "The tenant's audit trail" })
  @ApiResponse({ status: 200, type: AuditListResponseDto })
  @ApiResponse({ status: 403, type: SupportErrorDto, description: FORBIDDEN })
  auditList(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query() query: AuditListDto,
    @CurrentPlatformAdmin() admin: PlatformAuthenticated,
    @Req() req: FastifyRequest,
  ): Promise<AuditListResponse> {
    return this.gate.read(requestIdOf(req), admin.user.id, sessionId, 'audit', query, (tx, actor) =>
      this.audit.page(tx, actor.tenantId, query),
    );
  }

  @Get('audit/:id')
  @ApiOperation({ operationId: 'getSupportAuditEvent', summary: 'One audit event' })
  @ApiResponse({ status: 200, type: AuditEventViewDto })
  @ApiResponse({ status: 403, type: SupportErrorDto, description: FORBIDDEN })
  @ApiResponse({ status: 404, type: SupportErrorDto })
  auditEvent(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPlatformAdmin() admin: PlatformAuthenticated,
    @Req() req: FastifyRequest,
  ): Promise<AuditEventView> {
    return this.gate.read(
      requestIdOf(req),
      admin.user.id,
      sessionId,
      'audit_event',
      { eventId: id },
      (tx, actor) => this.audit.get(tx, actor, id),
    );
  }
}
