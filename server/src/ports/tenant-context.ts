/** Assembled from authenticated server state, never from request JSON. */
export type TenantContext = {
  tenantId: string;
  actorId: string;
  requestId: string;
  write?: { action: string; reason?: string; locationId: string };
};
