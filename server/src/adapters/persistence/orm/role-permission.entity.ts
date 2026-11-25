import { Column, Entity } from "typeorm";
import { DeletableIdentityRow } from "./identity-row.entity";

@Entity({ name: "role_permission" })
export class RolePermissionEntity extends DeletableIdentityRow {
  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "role_id", type: "bigint" })
  roleId!: string;

  @Column({ name: "permission_key", type: "text" })
  permissionKey!: string;
}
