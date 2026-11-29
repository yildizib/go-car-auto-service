export interface SupportSessionRecord {
  id: string;
  tenantId: string;
  reason: string;
  createdAt: string;
  expiresAt: string;
  endedAt: string | null;
}

export interface SupportSessionAccess {
  token: string;
  requestId: string;
}

export interface SupportSessionsPort {
  list(
    access: SupportSessionAccess,
    filter: { tenantId?: string; limit: number; offset: number },
  ): Promise<SupportSessionRecord[]>;
  open(
    access: SupportSessionAccess,
    input: { tenantId: string; reason: string; durationMinutes: number },
  ): Promise<SupportSessionRecord>;
  end(
    access: SupportSessionAccess,
    id: string,
  ): Promise<SupportSessionRecord | null>;
}

export class SupportSessionUnauthorized extends Error {}
export class SupportSessionConflict extends Error {}
