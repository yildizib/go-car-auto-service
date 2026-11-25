import { Column, Entity } from "typeorm";
import { IdentityRow } from "./identity-row.entity";

@Entity({ name: "actor" })
export class ActorEntity extends IdentityRow {
  @Column({ name: "kind", type: "text" })
  kind!: string;

  @Column({ name: "app_user_id", type: "bigint", nullable: true })
  appUserId!: string | null;

  @Column({ name: "platform_admin_id", type: "bigint", nullable: true })
  platformAdminId!: string | null;

  @Column({ name: "system_key", type: "text", nullable: true })
  systemKey!: string | null;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;
}
