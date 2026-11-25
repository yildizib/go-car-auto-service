import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity({ name: "service_visit" })
export class ServiceVisitEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "location_id", type: "bigint" })
  locationId!: string;

  @Column({ name: "customer_id", type: "bigint" })
  customerId!: string;

  @Column({ name: "vehicle_id", type: "bigint" })
  vehicleId!: string;

  @Column({ name: "appointment_id", type: "bigint", nullable: true })
  appointmentId!: string | null;

  @Column({ name: "previous_visit_id", type: "bigint", nullable: true })
  previousVisitId!: string | null;

  @Column({ name: "customer_name_snapshot", type: "text" })
  customerNameSnapshot!: string;

  @Column({ name: "plate_snapshot", type: "text" })
  plateSnapshot!: string;

  @Column({ name: "odometer_km", type: "integer", nullable: true })
  odometerKm!: number | null;

  @Column({ name: "odometer_unavailable_reason", type: "text", nullable: true })
  odometerUnavailableReason!: string | null;

  @Column({ name: "complaint", type: "text" })
  complaint!: string;

  @Column({ name: "result_summary", type: "text", nullable: true })
  resultSummary!: string | null;

  @Column({ name: "pending_items_reason", type: "text", nullable: true })
  pendingItemsReason!: string | null;

  @Column({ name: "cancellation_reason", type: "text", nullable: true })
  cancellationReason!: string | null;

  @Column({ name: "transfer_reason", type: "text", nullable: true })
  transferReason!: string | null;

  @Column({ name: "status", type: "text" })
  status!: string;

  @Column({ name: "closed_at", type: "timestamptz", nullable: true })
  closedAt!: Date | null;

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
