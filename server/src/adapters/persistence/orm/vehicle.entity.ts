import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity({ name: "vehicle" })
export class VehicleEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "plate", type: "text" })
  plate!: string;

  @Column({ name: "plate_country", type: "text", nullable: true })
  plateCountry!: string | null;

  @Column({ name: "normalized_plate", type: "text" })
  normalizedPlate!: string;

  @Column({ name: "vin", type: "text", nullable: true })
  vin!: string | null;

  @Column({ name: "make", type: "text", nullable: true })
  make!: string | null;

  @Column({ name: "model", type: "text", nullable: true })
  model!: string | null;

  @Column({ name: "status", type: "text" })
  status!: "active" | "inactive";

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
