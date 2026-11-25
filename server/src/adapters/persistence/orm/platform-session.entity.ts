import { Column, Entity } from "typeorm";
import { MutableIdentityRow } from "./identity-row.entity";

@Entity({ name: "platform_session" })
export class PlatformSessionEntity extends MutableIdentityRow {
  @Column({ name: "platform_admin_id", type: "bigint" })
  platformAdminId!: string;

  @Column({ name: "refresh_token_hash", type: "text" })
  refreshTokenHash!: string;

  @Column({ name: "expires_at", type: "timestamptz" })
  expiresAt!: Date;

  @Column({ name: "revoked_at", type: "timestamptz", nullable: true })
  revokedAt!: Date | null;

  @Column({ name: "access_token_hash", type: "text", nullable: true })
  accessTokenHash!: string | null;

  @Column({ name: "access_expires_at", type: "timestamptz", nullable: true })
  accessExpiresAt!: Date | null;
}
