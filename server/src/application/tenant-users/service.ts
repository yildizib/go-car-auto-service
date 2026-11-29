import { TenantUsersPort, TenantUserSelection } from "../../ports/tenant-users";
import { newSessionToken } from "../../domain/staff-auth/password";

export class TenantUserInputError extends Error {}
export class TenantUserConflict extends Error {}
export class TenantUserForbidden extends Error {}
export class TenantUserNotFound extends Error {}

export function tenantUserId(value: string): string {
  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]*$/.test(value) ||
    value.length > 19 ||
    BigInt(value) > 9223372036854775807n
  )
    throw new TenantUserInputError();
  return value;
}

export class TenantUsersService {
  constructor(private readonly store: TenantUsersPort) {}

  options(selection: TenantUserSelection) {
    return this.store.options(selection);
  }

  list(selection: TenantUserSelection, limit = "25", offset = "0") {
    if (
      typeof limit !== "string" ||
      typeof offset !== "string" ||
      !/^(?:0|[1-9][0-9]*)$/.test(limit) ||
      !/^(?:0|[1-9][0-9]*)$/.test(offset) ||
      limit.length > 3 ||
      offset.length > 7 ||
      Number(limit) < 1 ||
      Number(limit) > 100 ||
      Number(offset) > 1000000
    )
      throw new TenantUserInputError();
    return this.store.list(selection, Number(limit), Number(offset));
  }

  detail(selection: TenantUserSelection, id: string) {
    return this.store.detail(selection, tenantUserId(id));
  }

  assign(
    selection: TenantUserSelection,
    id: string,
    version: string,
    kind: string,
    targetId: string,
    granted: boolean,
  ) {
    tenantUserId(id);
    tenantUserId(version);
    tenantUserId(targetId);
    if (
      (kind !== "role" && kind !== "location") ||
      typeof granted !== "boolean"
    )
      throw new TenantUserInputError();
    return this.store.assign(selection, id, version, kind, targetId, granted);
  }

  async create(selection: TenantUserSelection, login: string, name: string) {
    if (
      typeof login !== "string" ||
      login.length < 1 ||
      login.length > 128 ||
      login !== login.trim() ||
      typeof name !== "string" ||
      name.length < 1 ||
      name.length > 200 ||
      name !== name.trim()
    )
      throw new TenantUserInputError();
    const temporaryPassword = newSessionToken();
    const id = await this.store.create(
      selection,
      login,
      name,
      temporaryPassword,
    );
    return { id, temporaryPassword };
  }

  async resetPassword(
    selection: TenantUserSelection,
    id: string,
    version: string,
  ) {
    tenantUserId(id);
    tenantUserId(version);
    const temporaryPassword = newSessionToken();
    await this.store.resetPassword(selection, id, version, temporaryPassword);
    return { temporaryPassword };
  }

  update(
    selection: TenantUserSelection,
    id: string,
    version: string,
    displayName: string,
    status: string,
  ) {
    tenantUserId(id);
    tenantUserId(version);
    if (
      typeof displayName !== "string" ||
      displayName !== displayName.trim() ||
      displayName.length < 1 ||
      displayName.length > 200 ||
      (status !== "active" && status !== "inactive")
    )
      throw new TenantUserInputError();
    return this.store.update(selection, id, version, displayName, status);
  }
}
