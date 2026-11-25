import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity({ name: "visit_handover" })
export class VisitHandoverEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "visit_id", type: "bigint" })
  visitId!: string;

  @Column({ name: "kind", type: "text" })
  kind!: string;

  @Column({ name: "person_name", type: "text" })
  personName!: string;

  @Column({ name: "person_phone", type: "text", nullable: true })
  personPhone!: string | null;

  @Column({ name: "national_id", type: "text", nullable: true })
  nationalId!: string | null;

  @Column({ name: "email", type: "text", nullable: true })
  email!: string | null;

  @Column({ name: "staff_user_id", type: "bigint" })
  staffUserId!: string;

  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "created_by", type: "bigint" })
  createdBy!: string;
}
