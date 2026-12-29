import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  ErrorResponseSchema,
  ProvisionTenantRequestSchema,
  ProvisionTenantResponseSchema,
  TenantSummarySchema,
  type ProvisionTenantResponse,
  type TenantSummary,
} from '@ge/contracts';
import type { FastifyRequest } from 'fastify';
import { createZodDto } from 'nestjs-zod';
import { PlatformRoute } from '../../auth/staff/permissions.decorator.js';
import { requestIdOf } from '../../common/request-id.js';
import { CurrentPlatformAdmin } from '../auth/platform-auth.guard.js';
import type { PlatformAuthenticated } from '../auth/platform-auth.service.js';
import { TenantsService } from './tenants.service.js';

class ProvisionTenantDto extends createZodDto(ProvisionTenantRequestSchema) {}
class ProvisionTenantResponseDto extends createZodDto(ProvisionTenantResponseSchema) {}
class TenantSummaryDto extends createZodDto(TenantSummarySchema) {}
class TenantsErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('platform-tenants')
@PlatformRoute()
@Controller('platform/tenants')
export class TenantsController {
  constructor(private readonly tenants: TenantsService) {}

  @Get()
  @ApiOperation({ operationId: 'listTenants', summary: 'All tenants with their counts' })
  @ApiResponse({ status: 200, type: [TenantSummaryDto] })
  @ApiResponse({ status: 401, type: TenantsErrorDto })
  list(
    @CurrentPlatformAdmin() admin: PlatformAuthenticated,
    @Req() req: FastifyRequest,
  ): Promise<TenantSummary[]> {
    return this.tenants.list(requestIdOf(req), admin.user.id);
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({
    operationId: 'provisionTenant',
    summary: 'Create a tenant with its first location and Tenant Admin',
  })
  @ApiResponse({ status: 201, type: ProvisionTenantResponseDto })
  @ApiResponse({ status: 401, type: TenantsErrorDto })
  @ApiResponse({ status: 409, type: TenantsErrorDto, description: 'login_taken' })
  provision(
    @Body() body: ProvisionTenantDto,
    @CurrentPlatformAdmin() admin: PlatformAuthenticated,
    @Req() req: FastifyRequest,
  ): Promise<ProvisionTenantResponse> {
    return this.tenants.provision(requestIdOf(req), admin.user.id, body);
  }
}
