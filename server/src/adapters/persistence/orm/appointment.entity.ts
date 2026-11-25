import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity({ name: "appointment" })
export class AppointmentEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "location_id", type: "bigint" })
  locationId!: string;

  @Column({ name: "customer_id", type: "bigint", nullable: true })
  customerId!: string | null;

  @Column({ name: "vehicle_id", type: "bigint", nullable: true })
  vehicleId!: string | null;

  @Column({ name: "contact_name", type: "text" })
  contactName!: string;

  @Column({ name: "contact_phone", type: "text" })
  contactPhone!: string;

  @Column({ name: "plate_hint", type: "text", nullable: true })
  plateHint!: string | null;

  @Column({ name: "scheduled_at", type: "timestamptz" })
  scheduledAt!: Date;

  @Column({ name: "reason", type: "text" })
  reason!: string;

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
