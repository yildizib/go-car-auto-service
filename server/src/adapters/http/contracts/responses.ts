import { ApiProperty } from "@nestjs/swagger";
export class HealthResponse {
  @ApiProperty({ enum: ["ok"] }) status!: "ok";
}
export class ErrorResponse {
  @ApiProperty({ example: 503 }) statusCode!: number;
  @ApiProperty({ example: "Service unavailable" }) message!: string;
  @ApiProperty({ format: "uuid" }) requestId!: string;
  @ApiProperty({ example: "/api/v1/health/ready" }) path!: string;
}
