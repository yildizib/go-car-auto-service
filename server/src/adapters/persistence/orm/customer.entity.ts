import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity({ name: "customer" })
export class CustomerEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "kind", type: "text" })
  kind!: string;

  @Column({ name: "first_name", type: "text", nullable: true })
  firstName!: string | null;

  @Column({ name: "last_name", type: "text", nullable: true })
  lastName!: string | null;

  @Column({ name: "organization_name", type: "text", nullable: true })
  organizationName!: string | null;

  @Column({ name: "phone", type: "text", nullable: true })
  phone!: string | null;

  @Column({ name: "email", type: "text", nullable: true })
  email!: string | null;

  @Column({ name: "national_id", type: "text", nullable: true })
  nationalId!: string | null;

  @Column({ name: "tax_id", type: "text", nullable: true })
  taxId!: string | null;

  @Column({ name: "status", type: "text" })
  status!: string;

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
