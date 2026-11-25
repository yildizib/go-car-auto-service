import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Post,
  Res,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiHeader,
  ApiOkResponse,
  ApiProperty,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiResponse,
  ApiServiceUnavailableResponse,
} from "@nestjs/swagger";
import {
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { Response } from "express";
import { PlatformAuth } from "../../../application/platform-auth/platform-auth";
import { PlatformRateGuard } from "./platform-rate.guard";
import { ErrorResponse } from "../contracts/responses";

export const PLATFORM_AUTH = Symbol("PLATFORM_AUTH");
class PasswordRequest {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(256) login!: string;
  @ApiProperty({ format: "password" })
  @IsString()
  @MinLength(1)
  @MaxLength(1024)
  password!: string;
}
class ChallengeRequest {
  @ApiProperty() @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) challenge!: string;
  @ApiProperty() @IsString() @Length(6, 6) @Matches(/^\d{6}$/) code!: string;
}
class RefreshRequest {
  @ApiProperty()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  refreshToken!: string;
}
class ChallengeResponse {
  @ApiProperty() challenge!: string;
}
class TokenResponse {
  @ApiProperty() accessToken!: string;
  @ApiProperty() refreshToken!: string;
  @ApiProperty({ format: "date-time" }) accessExpiresAt!: string;
  @ApiProperty({ format: "date-time" }) refreshExpiresAt!: string;
}
class PrincipalResponse {
  @ApiProperty() adminId!: string;
  @ApiProperty() actorId!: string;
  @ApiProperty() loginName!: string;
}
class SignedOutResponse {
  @ApiProperty({ enum: ["ok"] }) status!: "ok";
}
function bearer(header: string | undefined): string {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header ?? "");
  if (!match) throw new UnauthorizedException("Invalid credentials");
  return match[1];
}
function requestId(res: Response): string {
  const id = res.getHeader("x-request-id");
  if (typeof id !== "string")
    throw new Error("Request correlation unavailable");
  return id;
}
@ApiTags("platform-auth")
@Controller("platform/auth")
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiUnauthorizedResponse({ type: ErrorResponse })
export class PlatformAuthController {
  constructor(@Inject(PLATFORM_AUTH) private readonly auth: PlatformAuth) {}
  @Header("Cache-Control", "no-store")
  @ApiResponse({
    status: 429,
    type: ErrorResponse,
    description: "Too many requests",
  })
  @ApiServiceUnavailableResponse({ type: ErrorResponse })
  @UseGuards(PlatformRateGuard)
  @Post("challenge")
  @HttpCode(200)
  @ApiOkResponse({ type: ChallengeResponse })
  async challenge(
    @Body() body: PasswordRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ChallengeResponse> {
    const challenge = await this.auth.begin(
      body.login,
      body.password,
      requestId(response),
    );
    if (!challenge) throw new UnauthorizedException("Invalid credentials");
    return { challenge };
  }
  @Header("Cache-Control", "no-store")
  @ApiResponse({
    status: 429,
    type: ErrorResponse,
    description: "Too many requests",
  })
  @ApiServiceUnavailableResponse({ type: ErrorResponse })
  @UseGuards(PlatformRateGuard)
  @Post("verify")
  @HttpCode(200)
  @ApiOkResponse({ type: TokenResponse })
  async verify(
    @Body() body: ChallengeRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<TokenResponse> {
    const tokens = await this.auth.verify(
      body.challenge,
      body.code,
      requestId(response),
    );
    if (!tokens) throw new UnauthorizedException("Invalid credentials");
    return tokens;
  }
  @Header("Cache-Control", "no-store")
  @ApiResponse({
    status: 429,
    type: ErrorResponse,
    description: "Too many requests",
  })
  @ApiServiceUnavailableResponse({ type: ErrorResponse })
  @UseGuards(PlatformRateGuard)
  @Post("refresh")
  @HttpCode(200)
  @ApiOkResponse({ type: TokenResponse })
  async refresh(
    @Body() body: RefreshRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<TokenResponse> {
    const tokens = await this.auth.refresh(
      body.refreshToken,
      requestId(response),
    );
    if (!tokens) throw new UnauthorizedException("Invalid credentials");
    return tokens;
  }
  @Header("Cache-Control", "no-store")
  @Get("me")
  @ApiHeader({ name: "Authorization", required: true })
  @ApiOkResponse({ type: PrincipalResponse })
  async current(
    @Headers("authorization") authorization?: string,
  ): Promise<PrincipalResponse> {
    const user = await this.auth.current(bearer(authorization));
    if (!user) throw new UnauthorizedException("Invalid credentials");
    return user;
  }
  @Header("Cache-Control", "no-store")
  @Post("sign-out")
  @HttpCode(200)
  @ApiHeader({ name: "Authorization", required: true })
  @ApiOkResponse({ type: SignedOutResponse })
  async signOut(
    @Headers("authorization") authorization: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SignedOutResponse> {
    if (!(await this.auth.signOut(bearer(authorization), requestId(response))))
      throw new UnauthorizedException("Invalid credentials");
    return { status: "ok" };
  }
}
