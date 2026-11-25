import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity({ name: "location" })
export class LocationEntity {
  @PrimaryGeneratedColumn({ type: "bigint" })
  id!: string;

  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ type: "text" })
  name!: string;

  @Column({ type: "text" })
  status!: string;

  @Column({ name: "updated_at", type: "timestamptz", nullable: true })
  updatedAt!: Date | null;

  @Column({ name: "updated_by", type: "bigint", nullable: true })
  updatedBy!: string | null;
}
