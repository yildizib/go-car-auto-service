import { Column, Entity } from "typeorm";
import { MutableIdentityRow } from "./identity-row.entity";

@Entity({ name: "platform_admin" })
export class PlatformAdminEntity extends MutableIdentityRow {
  @Column({ name: "login_name", type: "text" })
  loginName!: string;

  @Column({ name: "password_hash", type: "text" })
  passwordHash!: string;

  @Column({ name: "status", type: "text" })
  status!: string;

  @Column({ name: "mfa_secret_ciphertext", type: "bytea", nullable: true })
  mfaSecretCiphertext!: Buffer | null;

  @Column({ name: "mfa_secret_nonce", type: "bytea", nullable: true })
  mfaSecretNonce!: Buffer | null;

  @Column({ name: "mfa_secret_tag", type: "bytea", nullable: true })
  mfaSecretTag!: Buffer | null;

  @Column({ name: "mfa_last_step", type: "bigint", nullable: true })
  mfaLastStep!: string | null;

  @Column({ name: "mfa_failures", type: "integer", default: 0 })
  mfaFailures!: number;

  @Column({ name: "mfa_locked_until", type: "timestamptz", nullable: true })
  mfaLockedUntil!: Date | null;

  @Column({ name: "password_failures", type: "integer", default: 0 })
  passwordFailures!: number;

  @Column({
    name: "password_locked_until",
    type: "timestamptz",
    nullable: true,
  })
  passwordLockedUntil!: Date | null;
}
