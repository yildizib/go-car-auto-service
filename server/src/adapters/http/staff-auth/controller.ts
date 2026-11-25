import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  Post,
  Res,
  UnauthorizedException,
  Header,
  UseFilters,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiBadRequestResponse,
} from "@nestjs/swagger";
import { Response } from "express";
import {
  StaffAuthFailure,
  StaffAuthService,
} from "../../../application/staff-auth/service";
import { ErrorResponse } from "../contracts/responses";
import {
  StaffCurrentResponse,
  StaffPasswordDto,
  StaffRefreshDto,
  StaffSessionResponse,
  StaffSignInDto,
} from "./dto";
import { STAFF_AUTH_SERVICE } from "./tokens";
import { StaffSignInFilter } from "./sign-in-filter";
function bearer(header: string | undefined): string {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header ?? "");
  if (!match) throw new UnauthorizedException("Invalid session");
  return match[1];
}
function requestId(res: Response): string {
  const id = res.getHeader("x-request-id");
  if (typeof id !== "string") throw new Error("Missing server request ID");
  return id;
}
async function mapFailure<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof StaffAuthFailure) {
      if (error.kind === "expired")
        throw new ForbiddenException("Temporary password expired");
      if (error.kind === "change_required")
        throw new ForbiddenException("Password change required");
      throw new UnauthorizedException("Invalid credentials or session");
    }
    throw error;
  }
}
@ApiTags("staff sessions")
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
@ApiForbiddenResponse({ type: ErrorResponse })
@Controller("staff/sessions")
export class StaffAuthController {
  constructor(
    @Inject(STAFF_AUTH_SERVICE) private readonly auth: StaffAuthService,
  ) {}
  @Header("Cache-Control", "no-store")
  @UseFilters(StaffSignInFilter)
  @Post("sign-in")
  @HttpCode(200)
  @ApiOperation({ summary: "Sign in a staff identity" })
  @ApiOkResponse({ type: StaffSessionResponse })
  signIn(
    @Body() body: StaffSignInDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return mapFailure(() =>
      this.auth.signIn(body.loginName, body.password, requestId(res)),
    );
  }
  @Header("Cache-Control", "no-store")
  @Post("refresh")
  @HttpCode(200)
  @ApiOperation({ summary: "Rotate staff session tokens" })
  @ApiOkResponse({ type: StaffSessionResponse })
  @ApiBody({ type: StaffRefreshDto })
  refresh(
    @Body() body: StaffRefreshDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return mapFailure(() =>
      this.auth.refresh(body.refreshToken, requestId(res)),
    );
  }
  @Header("Cache-Control", "no-store")
  @Post("password")
  @HttpCode(200)
  @ApiBearerAuth("staffAccess")
  @ApiOperation({ summary: "Change an initial temporary password" })
  @ApiOkResponse({ type: StaffSessionResponse })
  change(
    @Headers("authorization") header: string | undefined,
    @Body() body: StaffPasswordDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return mapFailure(() =>
      this.auth.changePassword(
        bearer(header),
        body.newPassword,
        requestId(res),
      ),
    );
  }
  @Header("Cache-Control", "no-store")
  @Post("sign-out")
  @HttpCode(200)
  @ApiBearerAuth("staffAccess")
  @ApiOperation({ summary: "Revoke the current staff session" })
  @ApiOkResponse({
    schema: {
      type: "object",
      properties: { signedOut: { type: "boolean", example: true } },
      required: ["signedOut"],
    },
  })
  signOut(
    @Headers("authorization") header: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return mapFailure(async () => {
      await this.auth.signOut(bearer(header), requestId(res));
      return { signedOut: true };
    });
  }
  @Header("Cache-Control", "no-store")
  @Get("current")
  @ApiBearerAuth("staffAccess")
  @ApiOperation({ summary: "Read the current staff session" })
  @ApiOkResponse({ type: StaffCurrentResponse })
  current(@Headers("authorization") header: string | undefined) {
    return mapFailure(() => this.auth.current(bearer(header), false));
  }
}
