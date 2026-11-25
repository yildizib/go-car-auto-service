import { Column, Entity } from "typeorm";
import { MutableIdentityRow } from "./identity-row.entity";

@Entity({ name: "location" })
export class LocationEntity extends MutableIdentityRow {
  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "name", type: "text" })
  name!: string;

  @Column({ name: "status", type: "text" })
  status!: string;
}
