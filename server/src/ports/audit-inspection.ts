export type AuditSelection = {
  token: string;
  tenant: string;
  location: string;
  requestId: string;
};

export type AuditFilters = {
  actorId?: string;
  from?: string;
  to?: string;
  locationId?: string;
  subjectType?: string;
  subjectId?: string;
  action?: string;
  reason?: string;
  before?: string;
  after?: string;
  requestId?: string;
};

export type AuditRecord = {
  id: string;
  tenantId: string | null;
  locationId: string | null;
  visitId: string | null;
  supportSessionId: string | null;
  action: string;
  subjectType: string;
  subjectId: string;
  beforeData: Record<string, unknown> | unknown[] | null;
  afterData: Record<string, unknown> | unknown[] | null;
  reason: string | null;
  actorNameSnapshot: string;
  requestId: string;
  createdAt: string;
  createdBy: string;
};

export interface AuditInspectionPort {
  list(
    selection: AuditSelection,
    filters: AuditFilters,
    limit: number,
    offset: number,
  ): Promise<AuditRecord[]>;
  detail(selection: AuditSelection, id: string): Promise<AuditRecord | null>;
}
