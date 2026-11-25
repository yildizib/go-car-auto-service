import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity({ name: "vehicle_customer" })
export class VehicleCustomerEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "vehicle_id", type: "bigint" })
  vehicleId!: string;

  @Column({ name: "customer_id", type: "bigint" })
  customerId!: string;

  @Column({ name: "valid_from", type: "timestamptz" })
  validFrom!: Date;

  @Column({ name: "valid_to", type: "timestamptz", nullable: true })
  validTo!: Date | null;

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
}
