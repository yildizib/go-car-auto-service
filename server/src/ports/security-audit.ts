export interface AuthenticationAuditIdentity {
  // Resolved by the trusted authentication flow, never supplied by a client.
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
