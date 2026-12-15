import {
  PERMISSION_KEYS,
  PermissionKey,
} from "../../domain/permissions/catalog";
import {
  AdministrationSelection,
  TenantAdministrationPort,
} from "../../ports/tenant-administration";

export class TenantAdministrationInputError extends Error {}
export class TenantAdministrationForbidden extends Error {}
export class TenantAdministrationNotFound extends Error {}
export class TenantAdministrationConflict extends Error {}

function id(value: string): string {
  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]*$/.test(value) ||
    value.length > 19 ||
    BigInt(value) > 9223372036854775807n
  )
    throw new TenantAdministrationInputError();
  return value;
}

function name(value: string): string {
  if (
    typeof value !== "string" ||
    value !== value.trim() ||
    value.length < 1 ||
    value.length > 200
  )
    throw new TenantAdministrationInputError();
  return value;
}

function status(value: string): "active" | "inactive" {
  if (value !== "active" && value !== "inactive")
    throw new TenantAdministrationInputError();
  return value;
}

export class TenantAdministrationService {
  constructor(private readonly store: TenantAdministrationPort) {}
  deleteRole(s: AdministrationSelection, roleId: string, version: string) {
    return this.store.deleteRole(s, id(roleId), id(version));
  }
  deletedRoles(s: AdministrationSelection, limit: number, offset: number) {
    return this.store.deletedRoles(s, limit, offset);
  }
  deletedRole(s: AdministrationSelection, roleId: string) {
    return this.store.deletedRole(s, id(roleId));
  }
  restoreRole(s: AdministrationSelection, roleId: string, version: string) {
    return this.store.restoreRole(s, id(roleId), id(version));
  }

  roles(s: AdministrationSelection) {
    return this.store.roles(s);
  }
  permissionCatalog(s: AdministrationSelection) {
    return this.store.permissionCatalog(s);
  }
  effectivePermissions(s: AdministrationSelection) {
    return this.store.effectivePermissions(s);
  }
  role(s: AdministrationSelection, roleId: string) {
    return this.store.role(s, id(roleId));
  }
  rolePermissions(s: AdministrationSelection, roleId: string) {
    return this.store.rolePermissions(s, id(roleId));
  }
  createRole(s: AdministrationSelection, roleName: string) {
    return this.store.createRole(s, name(roleName));
  }
  updateRole(
    s: AdministrationSelection,
    roleId: string,
    version: string,
    roleName: string,
    state: string,
  ) {
    return this.store.updateRole(
      s,
      id(roleId),
      id(version),
      name(roleName),
      status(state),
    );
  }
  setRolePermission(
    s: AdministrationSelection,
    roleId: string,
    version: string,
    key: string,
    granted: boolean,
  ) {
    id(roleId);
    id(version);
    if (
      typeof key !== "string" ||
      !PERMISSION_KEYS.includes(key as PermissionKey) ||
      typeof granted !== "boolean"
    )
      throw new TenantAdministrationInputError();
    return this.store.setRolePermission(
      s,
      roleId,
      version,
      key as PermissionKey,
      granted,
    );
  }
  locations(s: AdministrationSelection) {
    return this.store.locations(s);
  }
  location(s: AdministrationSelection, locationId: string) {
    return this.store.location(s, id(locationId));
  }
  createLocation(s: AdministrationSelection, locationName: string) {
    return this.store.createLocation(s, name(locationName));
  }
  updateLocation(
    s: AdministrationSelection,
    locationId: string,
    version: string,
    locationName: string,
    state: string,
  ) {
    return this.store.updateLocation(
      s,
      id(locationId),
      id(version),
      name(locationName),
      status(state),
    );
  }
  settings(s: AdministrationSelection) {
    return this.store.settings(s);
  }
  updateSettings(
    s: AdministrationSelection,
    version: string,
    tenantName: string,
    locale: string,
  ) {
    id(version);
    name(tenantName);
    if (locale !== "tr" && locale !== "en" && locale !== "es")
      throw new TenantAdministrationInputError();
    return this.store.updateSettings(s, version, tenantName, locale);
  }
}
