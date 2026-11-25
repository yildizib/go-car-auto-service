import { Column, Entity } from "typeorm";
import { DeletableIdentityRow } from "./identity-row.entity";

@Entity({ name: "membership_location" })
export class MembershipLocationEntity extends DeletableIdentityRow {
  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "membership_id", type: "bigint" })
  membershipId!: string;

  @Column({ name: "location_id", type: "bigint" })
  locationId!: string;
}
