import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Put,
  Post,
  Query,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiOkResponse,
  ApiProperty,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiNotFoundResponse,
} from "@nestjs/swagger";
import { IsBoolean, IsIn, IsString, Length, Matches } from "class-validator";
import { Response } from "express";
import { StaffAuthFailure } from "../../../application/staff-auth/service";
import {
  StaffContextInputError,
  StaffContextUnavailable,
} from "../../../application/staff-context/service";
import {
  TenantUserConflict,
  TenantUserForbidden,
  TenantUserInputError,
  TenantUserNotFound,
  TenantUsersService,
} from "../../../application/tenant-users/service";
import { ErrorResponse } from "../contracts/responses";

export const TENANT_USERS = Symbol("TENANT_USERS");
export class TenantUserResponse {
  @ApiProperty() id!: string;
  @ApiProperty() displayName!: string;
  @ApiProperty({ enum: ["active", "inactive"] }) status!: string;
  @ApiProperty() version!: string;
}
export class TenantUsersResponse {
  @ApiProperty({ type: [TenantUserResponse] }) items!: TenantUserResponse[];
}
export class TenantUserOption {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
}
export class TenantUserOptions {
  @ApiProperty({ type: [TenantUserOption] }) roles!: TenantUserOption[];
  @ApiProperty({ type: [TenantUserOption] }) locations!: TenantUserOption[];
}
export class TenantUserDetailResponse extends TenantUserResponse {
  @ApiProperty({ type: [String] }) roleIds!: string[];
  @ApiProperty({ type: [String] }) locationIds!: string[];
}
export class TenantUserAssignment {
  @ApiProperty({ pattern: "^[1-9][0-9]*$", maxLength: 19 })
  @IsString()
  @Matches(/^[1-9][0-9]*$/)
  @Length(1, 19)
  version!: string;

  @ApiProperty()
  @IsBoolean()
  granted!: boolean;
}
export class TenantUserCreate {
  @ApiProperty({ minLength: 1, maxLength: 128 })
  @IsString()
  @Length(1, 128)
  login!: string;

  @ApiProperty({ minLength: 1, maxLength: 200 })
  @IsString()
  @Length(1, 200)
  displayName!: string;
}
export class TenantUserVersion {
  @ApiProperty({ pattern: "^[1-9][0-9]*$", maxLength: 19 })
  @IsString()
  @Matches(/^[1-9][0-9]*$/)
  @Length(1, 19)
  version!: string;
}
export class TemporaryCredentialResponse {
  @ApiProperty() temporaryPassword!: string;
}
export class CreatedTenantUserResponse extends TemporaryCredentialResponse {
  @ApiProperty() id!: string;
}
export class AssignmentResponse {
  @ApiProperty() updated!: boolean;
}
export class TenantUserUpdate {
  @ApiProperty({ pattern: "^[1-9][0-9]*$", maxLength: 19 })
  @IsString()
  @Matches(/^[1-9][0-9]*$/)
  @Length(1, 19)
  version!: string;

  @ApiProperty({ minLength: 1, maxLength: 200 })
  @IsString()
  @Length(1, 200)
  displayName!: string;

  @ApiProperty({ enum: ["active", "inactive"] })
  @IsIn(["active", "inactive"])
  status!: "active" | "inactive";
}

function selection(
  authorization: string | undefined,
  tenantId: string,
  locationId: string,
  response: Response,
) {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization ?? "");
  if (!match) throw new UnauthorizedException("Invalid session");
  return {
    token: match[1],
    tenantId,
    locationId,
    requestId: String(response.getHeader("x-request-id")),
  };
}

async function map<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (
      error instanceof TenantUserInputError ||
      error instanceof StaffContextInputError
    )
      throw new BadRequestException("Invalid input");
    if (
      error instanceof TenantUserForbidden ||
      error instanceof StaffContextUnavailable
    )
      throw new ForbiddenException("Not permitted");
    if (error instanceof TenantUserNotFound)
      throw new NotFoundException("Membership unavailable");
    if (error instanceof TenantUserConflict)
      throw new ConflictException("Membership conflict");
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error.code === "40P01" || error.code === "40001")
    )
      throw new ConflictException("Membership conflict");
    if (error instanceof StaffAuthFailure) {
      if (error.kind === "change_required" || error.kind === "expired")
        throw new ForbiddenException("Password change required");
      throw new UnauthorizedException("Invalid session");
    }
    throw error;
  }
}

@ApiTags("tenant users")
@ApiBearerAuth("staffAccess")
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiNotFoundResponse({ type: ErrorResponse })
@ApiHeader({ name: "X-Tenant-Id", required: true })
@ApiHeader({ name: "X-Location-Id", required: true })
@Controller("staff/users")
export class TenantUsersController {
  constructor(
    @Inject(TENANT_USERS) private readonly users: TenantUsersService,
  ) {}

  @Post()
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: CreatedTenantUserResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  create(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) response: Response,
    @Body() body: TenantUserCreate,
  ) {
    return map(() =>
      this.users.create(
        selection(auth, tenant, location, response),
        body.login,
        body.displayName,
      ),
    );
  }

  @Post(":id/credentials")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: TemporaryCredentialResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  credentials(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
    @Body() body: TenantUserVersion,
  ) {
    return map(() =>
      this.users.resetPassword(
        selection(auth, tenant, location, response),
        id,
        body.version,
      ),
    );
  }

  @Get()
  @ApiQuery({
    name: "limit",
    required: false,
    schema: { type: "string", default: "25" },
  })
  @ApiQuery({
    name: "offset",
    required: false,
    schema: { type: "string", default: "0" },
  })
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: TenantUsersResponse,
    description: "Memberships ordered by ID; limit defaults to 25, offset to 0",
  })
  list(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) response: Response,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return map(async () => ({
      items: await this.users.list(
        selection(auth, tenant, location, response),
        limit,
        offset,
      ),
    }));
  }

  @Get("options")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: TenantUserOptions })
  options(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return map(() =>
      this.users.options(selection(auth, tenant, location, response)),
    );
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: TenantUserDetailResponse })
  detail(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
  ) {
    return map(() =>
      this.users.detail(selection(auth, tenant, location, response), id),
    );
  }

  @Put(":id/assignments/:kind/:targetId")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: AssignmentResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  assignment(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
    @Param("kind") kind: string,
    @Param("targetId") targetId: string,
    @Body() body: TenantUserAssignment,
  ) {
    return map(async () => {
      await this.users.assign(
        selection(auth, tenant, location, response),
        id,
        body.version,
        kind,
        targetId,
        body.granted,
      );
      return { updated: true };
    });
  }

  @Patch(":id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: TenantUserResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  update(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-tenant-id") tenant: string,
    @Headers("x-location-id") location: string,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
    @Body() body: TenantUserUpdate,
  ) {
    return map(() =>
      this.users.update(
        selection(auth, tenant, location, response),
        id,
        body.version,
        body.displayName,
        body.status,
      ),
    );
  }
}
