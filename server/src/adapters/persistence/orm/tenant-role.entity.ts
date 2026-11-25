import { Column, Entity } from "typeorm";
import { DeletableIdentityRow } from "./identity-row.entity";

@Entity({ name: "tenant_role" })
export class TenantRoleEntity extends DeletableIdentityRow {
  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "name", type: "text" })
  name!: string;

  @Column({ name: "protected_admin", type: "boolean", default: false })
  protectedAdmin!: boolean;

  @Column({ name: "status", type: "text" })
  status!: string;
}
