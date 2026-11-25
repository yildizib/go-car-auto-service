import { Column, Entity } from "typeorm";
import { MutableIdentityRow } from "./identity-row.entity";

@Entity({ name: "support_session" })
export class SupportSessionEntity extends MutableIdentityRow {
  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "platform_admin_id", type: "bigint" })
  platformAdminId!: string;

  @Column({ name: "reason", type: "text" })
  reason!: string;

  @Column({ name: "expires_at", type: "timestamptz" })
  expiresAt!: Date;

  @Column({ name: "ended_at", type: "timestamptz", nullable: true })
  endedAt!: Date | null;
}
