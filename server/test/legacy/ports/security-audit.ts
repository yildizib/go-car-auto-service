// Historical migration test contract; excluded from production.
export interface AuthenticationAuditIdentity {
  // Resolved after credential verification by the trusted authentication flow,
  // never supplied by a client. Null tenant means preselection/global identity.
  actorId: string;
  tenantId: string | null;
}
export interface SecurityAuditAuthorizer {
  resolveAuthentication(request: {
    action: "auth.success" | "auth.failure";
    authorization: unknown;
  }): Promise<AuthenticationAuditIdentity | null>;
  authorizeSupport(request: {
    action: "support.read";
    actorId: string;
    sessionId: string;
    authorization: unknown;
  }): Promise<boolean>;
}
export interface AuditedTenantSummary {
  id: string;
  name: string;
  status: string;
  defaultLocale: string;
}
