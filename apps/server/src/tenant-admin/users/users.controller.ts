import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CreateUserRequestSchema,
  CreateUserResponseSchema,
  ErrorResponseSchema,
  ResetPasswordResponseSchema,
  UpdateUserRequestSchema,
  UserViewSchema,
  type CreateUserResponse,
  type ResetPasswordResponse,
  type UserView,
} from '@ge/contracts';
import { createZodDto } from 'nestjs-zod';
import { CurrentActor, RequirePermissions, Tx, type Actor } from '../../auth/staff/index.js';
import type { Tx as Transaction } from '../../db/tx/tx-runner.js';
import { UsersService } from './users.service.js';

class CreateUserDto extends createZodDto(CreateUserRequestSchema) {}
class UpdateUserDto extends createZodDto(UpdateUserRequestSchema) {}
class UserViewDto extends createZodDto(UserViewSchema) {}
class CreateUserResponseDto extends createZodDto(CreateUserResponseSchema) {}
class ResetPasswordResponseDto extends createZodDto(ResetPasswordResponseSchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

@ApiTags('tenant-admin')
@RequirePermissions('user.manage')
@Controller('tenant/users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @ApiOperation({ operationId: 'listUsers', summary: 'List the tenant team' })
  @ApiResponse({ status: 200, type: [UserViewDto] })
  list(@Tx() tx: Transaction, @CurrentActor() actor: Actor): Promise<UserView[]> {
    return this.users.list(tx, actor);
  }

  @Post()
  @ApiOperation({ operationId: 'createUser', summary: 'Add a team member' })
  @ApiResponse({ status: 201, type: CreateUserResponseDto })
  @ApiResponse({ status: 404, type: ErrorDto, description: 'role_not_found, location_not_found' })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'login_taken' })
  create(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Body() body: CreateUserDto,
  ): Promise<CreateUserResponse> {
    return this.users.create(tx, actor, body);
  }

  @Patch(':membershipId')
  @ApiOperation({ operationId: 'updateUser', summary: 'Edit a team member' })
  @ApiResponse({ status: 200, type: UserViewDto })
  @ApiResponse({ status: 404, type: ErrorDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'version_conflict, last_admin' })
  update(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @Body() body: UpdateUserDto,
  ): Promise<UserView> {
    return this.users.update(tx, actor, membershipId, body);
  }

  @Post(':membershipId/reset-password')
  @HttpCode(200)
  @ApiOperation({ operationId: 'resetUserPassword', summary: 'Issue a new temporary password' })
  @ApiResponse({ status: 200, type: ResetPasswordResponseDto })
  @ApiResponse({ status: 404, type: ErrorDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'shared_login' })
  resetPassword(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
  ): Promise<ResetPasswordResponse> {
    return this.users.resetPassword(tx, actor, membershipId);
  }
}
