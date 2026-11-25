export type ContextChoice = { id: string; name: string };
export type ResolvedContext = {
  tenantId: string;
  tenantName: string;
  locationId: string;
  locationName: string;
  actorId: string;
};
export interface StaffContextStore {
  tenants(hash: string): Promise<ContextChoice[]>;
  locations(hash: string, tenantId: string): Promise<ContextChoice[]>;
  selection(
    hash: string,
    tenantId: string,
    locationId: string,
  ): Promise<ResolvedContext | null>;
}
