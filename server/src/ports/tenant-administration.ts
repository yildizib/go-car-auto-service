import { PermissionKey } from "../domain/permissions/catalog";
import { TenantUserSelection } from "./tenant-users";

export type AdministrationSelection = TenantUserSelection;
export type TenantRole = {
  id: string;
  name: string;
  status: "active" | "inactive";
  protectedAdmin: boolean;
  version: string;
};
export type TenantLocation = {
  id: string;
  name: string;
  status: "active" | "inactive";
  version: string;
};
export type TenantSettings = {
  id: string;
  name: string;
  defaultLocale: "tr" | "en" | "es";
  status: string;
  version: string;
};

/** Implementations must authorize each operation inside its scoped transaction. */
export interface TenantAdministrationPort {
  effectivePermissions(
    selection: AdministrationSelection,
  ): Promise<PermissionKey[]>;
  permissionCatalog(
    selection: AdministrationSelection,
  ): Promise<PermissionKey[]>;
  roles(selection: AdministrationSelection): Promise<TenantRole[]>;
  role(selection: AdministrationSelection, id: string): Promise<TenantRole>;
  rolePermissions(
    selection: AdministrationSelection,
    id: string,
  ): Promise<PermissionKey[]>;
  createRole(
    selection: AdministrationSelection,
    name: string,
  ): Promise<TenantRole>;
  updateRole(
    selection: AdministrationSelection,
    id: string,
    version: string,
    name: string,
    status: "active" | "inactive",
  ): Promise<TenantRole>;
  setRolePermission(
    selection: AdministrationSelection,
    id: string,
    version: string,
    key: PermissionKey,
    granted: boolean,
  ): Promise<void>;
  locations(selection: AdministrationSelection): Promise<TenantLocation[]>;
  location(
    selection: AdministrationSelection,
    id: string,
  ): Promise<TenantLocation>;
  createLocation(
    selection: AdministrationSelection,
    name: string,
  ): Promise<TenantLocation>;
  updateLocation(
    selection: AdministrationSelection,
    id: string,
    version: string,
    name: string,
    status: "active" | "inactive",
  ): Promise<TenantLocation>;
  settings(selection: AdministrationSelection): Promise<TenantSettings>;
  updateSettings(
    selection: AdministrationSelection,
    version: string,
    name: string,
    locale: "tr" | "en" | "es",
  ): Promise<TenantSettings>;
}
