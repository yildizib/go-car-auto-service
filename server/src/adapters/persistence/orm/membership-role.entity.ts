import { Column, Entity } from "typeorm";
import { DeletableIdentityRow } from "./identity-row.entity";

@Entity({ name: "membership_role" })
export class MembershipRoleEntity extends DeletableIdentityRow {
  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "membership_id", type: "bigint" })
  membershipId!: string;

  @Column({ name: "role_id", type: "bigint" })
  roleId!: string;
}
