import { Column, Entity } from "typeorm";
import { MutableIdentityRow } from "./identity-row.entity";

@Entity({ name: "app_user" })
export class AppUserEntity extends MutableIdentityRow {
  @Column({ name: "login_name", type: "text" })
  loginName!: string;

  @Column({ name: "password_hash", type: "text" })
  passwordHash!: string;

  @Column({ name: "must_change_password", type: "boolean" })
  mustChangePassword!: boolean;

  @Column({
    name: "temp_password_expires_at",
    type: "timestamptz",
    nullable: true,
  })
  tempPasswordExpiresAt!: Date | null;

  @Column({ name: "status", type: "text" })
  status!: string;
}
