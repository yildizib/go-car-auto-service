import { Column, Entity } from "typeorm";
import { MutableIdentityRow } from "./identity-row.entity";

@Entity({ name: "tenant_membership" })
export class TenantMembershipEntity extends MutableIdentityRow {
  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "user_id", type: "bigint" })
  userId!: string;

  @Column({ name: "display_name", type: "text" })
  displayName!: string;

  @Column({ name: "status", type: "text" })
  status!: string;
}
