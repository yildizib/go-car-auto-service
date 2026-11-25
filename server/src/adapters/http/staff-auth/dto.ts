import { ApiProperty } from "@nestjs/swagger";
import { IsString, Length, Matches } from "class-validator";
export class StaffSignInDto {
  @ApiProperty({ minLength: 1, maxLength: 128 })
  @IsString()
  @Length(1, 128)
  loginName!: string;
  @ApiProperty({ minLength: 8, maxLength: 256, writeOnly: true })
  @IsString()
  @Length(8, 256)
  password!: string;
}
export class StaffPasswordDto {
  @ApiProperty({ minLength: 8, maxLength: 256, writeOnly: true })
  @IsString()
  @Length(8, 256)
  newPassword!: string;
}
export class StaffRefreshDto {
  @ApiProperty({ minLength: 43, maxLength: 43, writeOnly: true })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  refreshToken!: string;
}
export class StaffSessionResponse {
  @ApiProperty() accessToken!: string;
  @ApiProperty() refreshToken!: string;
  @ApiProperty() mustChangePassword!: boolean;
  @ApiProperty({ type: String, example: "9007199254740993" }) userId!: string;
}
export class StaffCurrentResponse {
  @ApiProperty() mustChangePassword!: boolean;
  @ApiProperty({ type: String, example: "9007199254740993" }) userId!: string;
}
