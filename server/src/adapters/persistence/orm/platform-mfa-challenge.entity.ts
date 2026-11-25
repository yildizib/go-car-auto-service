import { Column, Entity } from "typeorm";
import { MutableIdentityRow } from "./identity-row.entity";

@Entity({ name: "platform_mfa_challenge" })
export class PlatformMfaChallengeEntity extends MutableIdentityRow {
  @Column({ name: "platform_admin_id", type: "bigint" })
  platformAdminId!: string;

  @Column({ name: "challenge_token_hash", type: "text" })
  challengeTokenHash!: string;

  @Column({ name: "expires_at", type: "timestamptz" })
  expiresAt!: Date;

  @Column({ name: "failed_attempts", type: "integer", default: 0 })
  failedAttempts!: number;

  @Column({ name: "consumed_at", type: "timestamptz", nullable: true })
  consumedAt!: Date | null;
}
