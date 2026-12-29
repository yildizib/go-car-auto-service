import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CreateRoleRequestSchema,
  ErrorResponseSchema,
  PermissionCatalogSchema,
  RoleViewSchema,
  UpdateRoleRequestSchema,
  type PermissionKey,
  type RoleView,
} from '@ge/contracts';
import { createZodDto } from 'nestjs-zod';
import { CurrentActor, RequirePermissions, Tx, type Actor } from '../../auth/staff/index.js';
import type { Tx as Transaction } from '../../db/tx/tx-runner.js';
import { RolesService } from './roles.service.js';

class CreateRoleDto extends createZodDto(CreateRoleRequestSchema) {}
class UpdateRoleDto extends createZodDto(UpdateRoleRequestSchema) {}
class RoleViewDto extends createZodDto(RoleViewSchema) {}
class PermissionCatalogDto extends createZodDto(PermissionCatalogSchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('tenant-admin')
@RequirePermissions('role.manage')
@Controller('tenant')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get('permissions')
  @ApiOperation({ operationId: 'listPermissions', summary: 'The fixed permission catalog' })
  @ApiResponse({ status: 200, type: PermissionCatalogDto })
  catalog(): { permissions: readonly PermissionKey[] } {
    return this.roles.catalog();
  }

  @Get('roles')
  @ApiOperation({ operationId: 'listRoles', summary: 'List the tenant roles' })
  @ApiResponse({ status: 200, type: [RoleViewDto] })
  list(@Tx() tx: Transaction, @CurrentActor() actor: Actor): Promise<RoleView[]> {
    return this.roles.list(tx, actor);
  }

  @Post('roles')
  @ApiOperation({ operationId: 'createRole', summary: 'Create a role' })
  @ApiResponse({ status: 201, type: RoleViewDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'name_taken' })
  create(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Body() body: CreateRoleDto,
  ): Promise<RoleView> {
    return this.roles.create(tx, actor, body);
  }

  @Patch('roles/:id')
  @ApiOperation({ operationId: 'updateRole', summary: 'Edit a role' })
  @ApiResponse({ status: 200, type: RoleViewDto })
  @ApiResponse({ status: 404, type: ErrorDto })
  @ApiResponse({
    status: 409,
    type: ErrorDto,
    description: 'version_conflict, protected_role, name_taken',
  })
  update(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateRoleDto,
  ): Promise<RoleView> {
    return this.roles.update(tx, actor, id, body);
  }
}
