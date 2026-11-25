import { Column, Entity } from "typeorm";
import { MutableIdentityRow } from "./identity-row.entity";

@Entity({ name: "platform_auth_rate_limit" })
export class PlatformAuthRateLimitEntity extends MutableIdentityRow {
  @Column({ name: "source_secret_hash", type: "text" })
  sourceSecretHash!: string;

  @Column({ name: "window_started_at", type: "timestamptz" })
  windowStartedAt!: Date;

  @Column({ name: "attempts", type: "integer" })
  attempts!: number;
}
