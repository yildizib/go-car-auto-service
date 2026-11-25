import { Column, Entity } from "typeorm";
import { IdentityRow } from "./identity-row.entity";

@Entity({ name: "permission_definition" })
export class PermissionDefinitionEntity extends IdentityRow {
  @Column({ name: "permission_key", type: "text" })
  permissionKey!: string;

  @Column({ name: "description", type: "text" })
  description!: string;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "created_by", type: "bigint" })
  createdBy!: string;
}
