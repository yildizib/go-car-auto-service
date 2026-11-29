// Historical migration test contract; excluded from production.
export interface PlatformAuthorizer {
  authorize(
    action: "global_admin.tenant.inspect",
    authorization: unknown,
  ): Promise<boolean>;
}
export interface PlatformTenantMetadata {
  id: string;
  name: string;
  status: string;
  defaultLocale: string;
}
export interface PlatformTenantInspector {
  inspectTenant(
    tenantId: string,
    authorization: unknown,
  ): Promise<PlatformTenantMetadata | null>;
}
