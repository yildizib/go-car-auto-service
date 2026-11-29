/** The adapter must revalidate and lock the platform session in its own
 * restricted transaction. Resolving create means that transaction committed. */
export interface PlatformTenantAccess {
  token: string;
  requestId: string;
}

export interface PlatformTenantSummary {
  id: string;
  name: string;
  status: string;
  defaultLocale: string;
}

export interface ProvisionTenantInput {
  name: string;
  defaultLocale: "tr" | "en" | "es";
  locationName: string;
  adminLogin: string;
  adminName: string;
  passwordHash: string;
}

export interface PlatformTenantsPort {
  list(
    access: PlatformTenantAccess,
    limit: number,
    offset: number,
  ): Promise<PlatformTenantSummary[]>;
  detail(
    access: PlatformTenantAccess,
    id: string,
  ): Promise<PlatformTenantSummary | null>;
  create(
    access: PlatformTenantAccess,
    input: ProvisionTenantInput,
  ): Promise<PlatformTenantSummary>;
}
