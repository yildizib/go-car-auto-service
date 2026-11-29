import {
  ContextChoice,
  ResolvedContext,
  StaffContextStore,
} from "../../../ports/staff-context/store";
import { ScopedDataSource } from "../orm/runtime-sources";
import {
  staffContextStatement,
  withStaffTransaction,
} from "../staff-auth/orm-scope";

export class OrmStaffContextStore implements StaffContextStore {
  constructor(
    private readonly source: ScopedDataSource<"staff">,
    private readonly expectedRole: string,
  ) {}

  async tenants(hash: string): Promise<ContextChoice[]> {
    return withStaffTransaction(this.source, this.expectedRole, (manager) =>
      staffContextStatement(manager, "tenants", [hash]),
    );
  }

  async locations(hash: string, tenantId: string): Promise<ContextChoice[]> {
    return withStaffTransaction(this.source, this.expectedRole, (manager) =>
      staffContextStatement(manager, "locations", [hash, tenantId]),
    );
  }

  async selection(
    hash: string,
    tenantId: string,
    locationId: string,
  ): Promise<ResolvedContext | null> {
    const rows = await withStaffTransaction(
      this.source,
      this.expectedRole,
      (manager) =>
        staffContextStatement(manager, "selection", [
          hash,
          tenantId,
          locationId,
        ]),
    );
    if (rows.length !== 1) return null;
    const r = rows[0];
    return {
      tenantId: r.tenant_id,
      tenantName: r.tenant_name,
      locationId: r.location_id,
      locationName: r.location_name,
      actorId: r.actor_id,
    };
  }
}
