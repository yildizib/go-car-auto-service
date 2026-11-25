import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity({ name: "customer_contact" })
export class CustomerContactEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "customer_id", type: "bigint" })
  customerId!: string;

  @Column({ name: "full_name", type: "text" })
  fullName!: string;

  @Column({ name: "phone", type: "text" })
  phone!: string;

  @Column({ name: "email", type: "text", nullable: true })
  email!: string | null;

  @Column({ name: "is_primary", type: "boolean", default: false })
  isPrimary!: boolean;

  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "version", type: "bigint", default: 1 })
  version!: string;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "created_by", type: "bigint" })
  createdBy!: string;

  @Column({ name: "updated_at", type: "timestamptz", nullable: true })
  updatedAt!: Date | null;

  @Column({ name: "updated_by", type: "bigint", nullable: true })
  updatedBy!: string | null;

  @Column({ name: "deleted_at", type: "timestamptz", nullable: true })
  deletedAt!: Date | null;

  @Column({ name: "deleted_by", type: "bigint", nullable: true })
  deletedBy!: string | null;
}
