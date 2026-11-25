import { Column, PrimaryGeneratedColumn } from "typeorm";

export abstract class IdentityRow {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;
}

export abstract class MutableIdentityRow extends IdentityRow {
  @Column({ type: "bigint", default: 1 })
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

export abstract class DeletableIdentityRow extends MutableIdentityRow {
  @Column({ name: "deleted_at", type: "timestamptz", nullable: true })
  deletedAt!: Date | null;

  @Column({ name: "deleted_by", type: "bigint", nullable: true })
  deletedBy!: string | null;
}
