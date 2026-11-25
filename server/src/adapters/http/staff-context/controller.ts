import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBadRequestResponse,
  ApiInternalServerErrorResponse,
  ApiParam,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiProperty,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { IsString, Matches } from "class-validator";
import { StaffAuthFailure } from "../../../application/staff-auth/service";
import {
  StaffContextService,
  StaffContextUnavailable,
  StaffContextInputError,
} from "../../../application/staff-context/service";
import { ErrorResponse } from "../contracts/responses";
export const STAFF_CONTEXT_SERVICE = Symbol("STAFF_CONTEXT_SERVICE");
export class Choice {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty() name!: string;
}
export class ChoiceList {
  @ApiProperty({ type: [Choice] }) items!: Choice[];
}
export class SelectionInput {
  @ApiProperty({ type: String })
  @IsString()
  @Matches(/^[1-9][0-9]*$/)
  tenantId!: string;
  @ApiProperty({ type: String })
  @IsString()
  @Matches(/^[1-9][0-9]*$/)
  locationId!: string;
}
export class SelectionOutput {
  @ApiProperty({ type: Choice }) tenant!: Choice;
  @ApiProperty({ type: Choice }) location!: Choice;
}
function bearer(header: string | undefined): string {
  const m = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header ?? "");
  if (!m) throw new UnauthorizedException("Invalid session");
  return m[1];
}
async function map<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof StaffContextInputError)
      throw new BadRequestException("Invalid identifier");
    if (e instanceof StaffContextUnavailable)
      throw new ForbiddenException("Selection unavailable");
    if (e instanceof StaffAuthFailure) {
      if (e.kind === "change_required" || e.kind === "expired")
        throw new ForbiddenException("Password change required");
      throw new UnauthorizedException("Invalid session");
    }
    throw e;
  }
}
@ApiTags("staff context")
@ApiBearerAuth("staffAccess")
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiInternalServerErrorResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@Controller("staff/context")
export class StaffContextController {
  constructor(
    @Inject(STAFF_CONTEXT_SERVICE)
    private readonly service: StaffContextService,
  ) {}
  @Get("tenants")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: ChoiceList })
  tenants(@Headers("authorization") header: string | undefined) {
    return map(async () => ({
      items: await this.service.tenants(bearer(header)),
    }));
  }
  @ApiParam({
    name: "tenantId",
    schema: { type: "string", pattern: "^[1-9][0-9]*$", maxLength: 19 },
  })
  @Get("tenants/:tenantId/locations")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: ChoiceList })
  locations(
    @Headers("authorization") header: string | undefined,
    @Param("tenantId") id: string,
  ) {
    return map(async () => ({
      items: await this.service.locations(bearer(header), id),
    }));
  }
  @Post("selection")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: SelectionOutput })
  select(
    @Headers("authorization") header: string | undefined,
    @Body() body: SelectionInput,
  ) {
    return map(async () => {
      const value = await this.service.resolve(
        bearer(header),
        body.tenantId,
        body.locationId,
      );
      return {
        tenant: { id: value.tenantId, name: value.tenantName },
        location: { id: value.locationId, name: value.locationName },
      };
    });
  }
}
