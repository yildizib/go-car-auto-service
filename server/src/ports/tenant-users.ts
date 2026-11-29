export type TenantUser = {
  id: string;
  displayName: string;
  status: string;
  version: string;
};

export type TenantUserSelection = {
  token: string;
  tenantId: string;
  locationId: string;
  requestId: string;
};

export interface TenantUsersPort {
  options(selection: TenantUserSelection): Promise<{
    roles: { id: string; name: string }[];
    locations: { id: string; name: string }[];
  }>;
  list(
    selection: TenantUserSelection,
    limit: number,
    offset: number,
  ): Promise<TenantUser[]>;
  detail(selection: TenantUserSelection, id: string): Promise<TenantUserDetail>;
  assign(
    selection: TenantUserSelection,
    id: string,
    version: string,
    kind: "role" | "location",
    targetId: string,
    granted: boolean,
  ): Promise<void>;
  create(
    selection: TenantUserSelection,
    login: string,
    displayName: string,
    password: string,
  ): Promise<string>;
  resetPassword(
    selection: TenantUserSelection,
    id: string,
    version: string,
    password: string,
  ): Promise<void>;
  update(
    selection: TenantUserSelection,
    id: string,
    version: string,
    displayName: string,
    status: "active" | "inactive",
  ): Promise<TenantUser>;
}

export type TenantUserDetail = TenantUser & {
  roleIds: string[];
  locationIds: string[];
};
