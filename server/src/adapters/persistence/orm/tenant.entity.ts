import { Column, Entity } from "typeorm";
import { MutableIdentityRow } from "./identity-row.entity";

@Entity({ name: "tenant" })
export class TenantEntity extends MutableIdentityRow {
  @Column({ name: "name", type: "text" })
  name!: string;

  @Column({ name: "status", type: "text" })
  status!: string;

  @Column({ name: "default_locale", type: "text" })
  defaultLocale!: string;
}
