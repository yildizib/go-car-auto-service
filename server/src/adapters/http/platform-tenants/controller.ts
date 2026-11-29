import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiProperty,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { IsIn, IsString, Length } from "class-validator";
import { Response } from "express";
import {
  PlatformTenantConflict,
  PlatformTenantInputError,
  PlatformTenantUnauthorized,
  PlatformTenantsService,
} from "../../../application/platform-tenants/service";
import { ErrorResponse } from "../contracts/responses";

export const PLATFORM_TENANTS = Symbol("PLATFORM_TENANTS");

class CreateTenant {
  @ApiProperty({ minLength: 1, maxLength: 200 })
  @IsString()
  @Length(1, 200)
  name!: string;
  @ApiProperty({ enum: ["tr", "en", "es"] })
  @IsIn(["tr", "en", "es"])
  defaultLocale!: string;
  @ApiProperty({ minLength: 1, maxLength: 200 })
  @IsString()
  @Length(1, 200)
  locationName!: string;
  @ApiProperty({ minLength: 1, maxLength: 128 })
  @IsString()
  @Length(1, 128)
  adminLogin!: string;
  @ApiProperty({ minLength: 1, maxLength: 200 })
  @IsString()
  @Length(1, 200)
  adminName!: string;
}
class TenantResponse {
  @ApiProperty({ pattern: "^[1-9][0-9]*$", type: String }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ enum: ["tr", "en", "es"] }) defaultLocale!: string;
}
class TenantListResponse {
  @ApiProperty({ type: [TenantResponse] }) items!: TenantResponse[];
}
class CreatedResponse {
  @ApiProperty({ type: TenantResponse }) tenant!: TenantResponse;
  @ApiProperty({
    description: "One-time temporary credential; transfer securely.",
  })
  temporaryPassword!: string;
}
function access(header: string | undefined, response: Response) {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header ?? "");
  if (!match) throw new UnauthorizedException("Invalid session");
  const requestId = response.getHeader("x-request-id");
  if (typeof requestId !== "string")
    throw new Error("Request correlation unavailable");
  return { token: match[1], requestId };
}
async function map<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof PlatformTenantInputError)
      throw new BadRequestException("Invalid input");
    if (error instanceof PlatformTenantUnauthorized)
      throw new UnauthorizedException("Invalid session");
    if (error instanceof PlatformTenantConflict)
      throw new ConflictException("Provisioning conflict");
    throw error;
  }
}

@ApiTags("platform tenants")
@ApiHeader({
  name: "Authorization",
  required: true,
  description: "Platform access bearer token",
})
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@Controller("platform/tenants")
export class PlatformTenantsController {
  constructor(
    @Inject(PLATFORM_TENANTS) private readonly service: PlatformTenantsService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiQuery({ name: "limit", required: false })
  @ApiQuery({ name: "offset", required: false })
  @ApiOkResponse({ type: TenantListResponse })
  async list(
    @Headers("authorization") auth: string | undefined,
    @Res({ passthrough: true }) response: Response,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return {
      items: await map(() =>
        this.service.list(access(auth, response), limit, offset),
      ),
    };
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: TenantResponse })
  @ApiNotFoundResponse({ type: ErrorResponse })
  async detail(
    @Headers("authorization") auth: string | undefined,
    @Res({ passthrough: true }) response: Response,
    @Param("id") id: string,
  ) {
    const tenant = await map(() =>
      this.service.detail(access(auth, response), id),
    );
    if (!tenant) throw new NotFoundException("Tenant unavailable");
    return tenant;
  }

  @Post()
  @Header("Cache-Control", "no-store")
  @ApiCreatedResponse({ type: CreatedResponse })
  @ApiConflictResponse({ type: ErrorResponse })
  create(
    @Headers("authorization") auth: string | undefined,
    @Res({ passthrough: true }) response: Response,
    @Body() body: CreateTenant,
  ) {
    return map(() => this.service.create(access(auth, response), body));
  }
}
