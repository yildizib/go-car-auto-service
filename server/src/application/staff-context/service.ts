import { StaffAuthService, StaffAuthFailure } from "../staff-auth/service";
import { tokenHash } from "../../domain/staff-auth/password";
import { StaffContextStore } from "../../ports/staff-context/store";

export class StaffContextUnavailable extends Error {}
export class StaffContextInputError extends Error {}
function decimalId(value: string): string {
  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]*$/.test(value) ||
    value.length > 19 ||
    BigInt(value) > 9223372036854775807n
  )
    throw new StaffContextInputError();
  return value;
}
export class StaffContextService {
  constructor(
    private readonly auth: StaffAuthService,
    private readonly store: StaffContextStore,
  ) {}
  private async hash(token: string): Promise<string> {
    const hash = tokenHash(token);
    if (!hash) throw new StaffAuthFailure("invalid");
    await this.auth.current(token, true);
    return hash;
  }
  async tenants(token: string) {
    return this.store.tenants(await this.hash(token));
  }
  async locations(token: string, tenantId: string) {
    const id = decimalId(tenantId),
      hash = await this.hash(token);
    if (!(await this.store.tenants(hash)).some((t) => t.id === id))
      throw new StaffContextUnavailable();
    return this.store.locations(hash, id);
  }
  async resolve(token: string, tenantId: string, locationId: string) {
    const tenant = decimalId(tenantId),
      location = decimalId(locationId),
      hash = await this.hash(token);
    const selection = await this.store.selection(hash, tenant, location);
    if (!selection) throw new StaffContextUnavailable();
    return selection;
  }
}
