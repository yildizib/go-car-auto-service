import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiProperty,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { IsBoolean, IsIn, IsString, Length, Matches } from "class-validator";
import { Request, Response } from "express";
import { StaffAuthFailure } from "../../../application/staff-auth/service";
import {
  StaffContextInputError,
  StaffContextUnavailable,
} from "../../../application/staff-context/service";
import {
  TenantAdministrationConflict,
  TenantAdministrationForbidden,
  TenantAdministrationInputError,
  TenantAdministrationNotFound,
  TenantAdministrationService,
} from "../../../application/tenant-administration/service";
import { PERMISSION_KEYS } from "../../../domain/permissions/catalog";
import { ErrorResponse } from "../contracts/responses";
import { pagination } from "../contracts/scalars";

export const TENANT_ADMINISTRATION = Symbol("TENANT_ADMINISTRATION");

class NamedRecordResponse {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ["active", "inactive"] }) status!: string;
  @ApiProperty() version!: string;
}

class RoleResponse extends NamedRecordResponse {
  @ApiProperty() protectedAdmin!: boolean;
}

class RolesResponse {
  @ApiProperty({ type: [RoleResponse] }) items!: RoleResponse[];
}

class LocationsResponse {
  @ApiProperty({ type: [NamedRecordResponse] }) items!: NamedRecordResponse[];
}

class PermissionsResponse {
  @ApiProperty({ enum: PERMISSION_KEYS, isArray: true }) items!: string[];
}

class SettingsResponse extends NamedRecordResponse {
  @ApiProperty({ enum: ["tr", "en", "es"] }) defaultLocale!: string;
}

class NameInput {
  @ApiProperty({ minLength: 1, maxLength: 200 })
  @IsString()
  @Length(1, 200)
  name!: string;
}

class VersionInput {
  @ApiProperty({ pattern: "^[1-9][0-9]*$", maxLength: 19 })
  @IsString()
  @Matches(/^[1-9][0-9]*$/)
  @Length(1, 19)
  version!: string;
}
class RoleVersionResponse extends VersionInput {
  @ApiProperty() id!: string;
}
class TrashedRoleResponse extends RoleResponse {
  @ApiProperty({ format: "date-time" }) deletedAt!: string;
  @ApiProperty() deletedBy!: string;
}
class TrashedRolesResponse {
  @ApiProperty({ type: [TrashedRoleResponse] }) items!: TrashedRoleResponse[];
}

class RecordUpdateInput extends VersionInput {
  @ApiProperty({ minLength: 1, maxLength: 200 })
  @IsString()
  @Length(1, 200)
  name!: string;

  @ApiProperty({ enum: ["active", "inactive"] })
  @IsIn(["active", "inactive"])
  status!: string;
}

class GrantInput extends VersionInput {
  @ApiProperty()
  @IsBoolean()
  granted!: boolean;
}

class GrantResponse {
  @ApiProperty() updated!: boolean;
}

class SettingsUpdateInput extends VersionInput {
  @ApiProperty({ minLength: 1, maxLength: 200 })
  @IsString()
  @Length(1, 200)
  name!: string;

  @ApiProperty({ enum: ["tr", "en", "es"] })
  @IsIn(["tr", "en", "es"])
  defaultLocale!: string;
}

function selection(request: Request, response: Response) {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(
    request.get("authorization") ?? "",
  );
  if (!match) throw new UnauthorizedException("Invalid session");
  return {
    token: match[1],
    tenantId: request.get("x-tenant-id") ?? "",
    locationId: request.get("x-location-id") ?? "",
    requestId: String(response.getHeader("x-request-id")),
  };
}

async function map<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (
      error instanceof TenantAdministrationInputError ||
      error instanceof StaffContextInputError
    )
      throw new BadRequestException("Invalid input");
    if (
      error instanceof TenantAdministrationForbidden ||
      error instanceof StaffContextUnavailable
    )
      throw new ForbiddenException("Not permitted");
    if (error instanceof TenantAdministrationNotFound)
      throw new NotFoundException("Record unavailable");
    if (error instanceof TenantAdministrationConflict)
      throw new ConflictException("Administration conflict");
    if (error instanceof StaffAuthFailure) {
      if (error.kind === "change_required" || error.kind === "expired")
        throw new ForbiddenException("Password change required");
      throw new UnauthorizedException("Invalid session");
    }
    throw error;
  }
}

@ApiTags("tenant administration")
@ApiBearerAuth("staffAccess")
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@ApiNotFoundResponse({ type: ErrorResponse })
@ApiHeader({ name: "X-Tenant-Id", required: true })
@ApiHeader({ name: "X-Location-Id", required: true })
@Controller("staff/administration")
export class TenantAdministrationController {
  constructor(
    @Inject(TENANT_ADMINISTRATION)
    private readonly administration: TenantAdministrationService,
  ) {}

  @Get("access")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: PermissionsResponse })
  access(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return map(async () => ({
      items: await this.administration.effectivePermissions(
        selection(request, response),
      ),
    }));
  }

  @Get("roles")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: RolesResponse })
  roles(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return map(async () => ({
      items: await this.administration.roles(selection(request, response)),
    }));
  }

  @Get("roles/catalog")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: PermissionsResponse })
  catalog(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return map(async () => ({
      items: await this.administration.permissionCatalog(
        selection(request, response),
      ),
    }));
  }

  @Get("roles/:id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: RoleResponse })
  role(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
  ) {
    return map(() =>
      this.administration.role(selection(request, response), id),
    );
  }

  @Get("roles/:id/permissions")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: PermissionsResponse })
  permissions(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
  ) {
    return map(async () => ({
      items: await this.administration.rolePermissions(
        selection(request, response),
        id,
      ),
    }));
  }

  @Post("roles")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: RoleResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  createRole(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: NameInput,
  ) {
    return map(() =>
      this.administration.createRole(selection(request, response), body.name),
    );
  }

  @Patch("roles/:id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: RoleResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  updateRole(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
    @Body() body: RecordUpdateInput,
  ) {
    return map(() =>
      this.administration.updateRole(
        selection(request, response),
        id,
        body.version,
        body.name,
        body.status,
      ),
    );
  }
  @Post("roles/:id/delete")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: RoleVersionResponse,
    description:
      "Requires role.manage and the current version. Protected or assigned roles cannot be deleted.",
  })
  @ApiConflictResponse({ type: ErrorResponse })
  deleteRole(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
    @Body() body: VersionInput,
  ) {
    return map(() =>
      this.administration.deleteRole(
        selection(request, response),
        id,
        body.version,
      ),
    );
  }

  @Put("roles/:id/permissions/:key")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: GrantResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  grant(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
    @Param("key") key: string,
    @Body() body: GrantInput,
  ) {
    return map(async () => {
      await this.administration.setRolePermission(
        selection(request, response),
        id,
        body.version,
        key,
        body.granted,
      );
      return { updated: true };
    });
  }

  @Get("locations")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: LocationsResponse })
  locations(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return map(async () => ({
      items: await this.administration.locations(selection(request, response)),
    }));
  }

  @Get("locations/:id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: NamedRecordResponse })
  location(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
  ) {
    return map(() =>
      this.administration.location(selection(request, response), id),
    );
  }

  @Post("locations")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: NamedRecordResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  createLocation(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: NameInput,
  ) {
    return map(() =>
      this.administration.createLocation(
        selection(request, response),
        body.name,
      ),
    );
  }

  @Patch("locations/:id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: NamedRecordResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  updateLocation(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
    @Body() body: RecordUpdateInput,
  ) {
    return map(() =>
      this.administration.updateLocation(
        selection(request, response),
        id,
        body.version,
        body.name,
        body.status,
      ),
    );
  }

  @Get("settings")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: SettingsResponse })
  settings(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return map(() =>
      this.administration.settings(selection(request, response)),
    );
  }

  @Patch("settings")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: SettingsResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  updateSettings(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: SettingsUpdateInput,
  ) {
    return map(() =>
      this.administration.updateSettings(
        selection(request, response),
        body.version,
        body.name,
        body.defaultLocale,
      ),
    );
  }
}

@ApiTags("trash")
@ApiBearerAuth("staffAccess")
@ApiHeader({ name: "X-Tenant-Id", required: true })
@ApiHeader({ name: "X-Location-Id", required: true })
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@Controller("trash/roles")
export class RoleTrashController {
  constructor(
    @Inject(TENANT_ADMINISTRATION)
    private readonly administration: TenantAdministrationService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiQuery({
    name: "limit",
    required: false,
    schema: { type: "integer", minimum: 1, maximum: 100, default: 25 },
  })
  @ApiQuery({
    name: "offset",
    required: false,
    schema: { type: "integer", minimum: 0, maximum: 1000000, default: 0 },
  })
  @ApiOkResponse({
    type: TrashedRolesResponse,
    description:
      "Deleted nonprotected roles in the selected tenant. Requires role.manage and trash.read.",
  })
  list(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Query("limit") limit: unknown,
    @Query("offset") offset: unknown,
  ) {
    return map(async () => {
      const s = selection(request, response);
      const page = pagination(limit, offset);
      return {
        items: await this.administration.deletedRoles(
          s,
          page.limit,
          page.offset,
        ),
      };
    });
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: TrashedRoleResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  detail(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
  ) {
    return map(() =>
      this.administration.deletedRole(selection(request, response), id),
    );
  }

  @Post(":id/restore")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({
    type: RoleVersionResponse,
    description:
      "Also requires trash.restore, the current version and an available role name.",
  })
  @ApiNotFoundResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  restore(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
    @Body() body: VersionInput,
  ) {
    return map(() =>
      this.administration.restoreRole(
        selection(request, response),
        id,
        body.version,
      ),
    );
  }
}
