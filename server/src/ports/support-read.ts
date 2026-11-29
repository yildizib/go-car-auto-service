export interface AuditedTenantSummary {
  id: string;
  name: string;
  status: string;
  defaultLocale: string;
}

export interface SupportReadPort {
  readTenantSummary(request: {
    accessToken: string;
    supportSessionId: string;
    requestId: string;
  }): Promise<AuditedTenantSummary>;
}
