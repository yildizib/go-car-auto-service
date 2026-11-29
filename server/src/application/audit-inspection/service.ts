import {
  AuditFilters,
  AuditInspectionPort,
  AuditRecord,
  AuditSelection,
} from "../../ports/audit-inspection";
import { auditInstant } from "../../domain/audit-inspection/instant";

export class AuditInputError extends Error {}
export class AuditForbidden extends Error {}
export class AuditNotFound extends Error {}

const maximumId = 9223372036854775807n;
function id(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]{0,18}$/.test(value) ||
    BigInt(value) > maximumId
  )
    throw new AuditInputError();
  return value;
}
function instant(value: unknown): string {
  const result = auditInstant(value);
  if (result === null) throw new AuditInputError();
  return result;
}
function safe(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(safe);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([key]) =>
            !/(password|secret|token|credential|storage_key)/i.test(key),
        )
        .map(([key, item]) => [key, safe(item)]),
    );
  }
  return value;
}
function dto(record: AuditRecord) {
  return {
    id: record.id,
    locationId: record.locationId,
    visitId: record.visitId,
    supportSessionId: record.supportSessionId,
    action: record.action,
    subjectType: record.subjectType,
    subjectId: record.subjectId,
    beforeData: safe(record.beforeData),
    afterData: safe(record.afterData),
    reason: record.reason,
    actorName: record.actorNameSnapshot,
    requestId: record.requestId,
    createdAt: record.createdAt,
    actorId: record.createdBy,
  };
}
export class AuditInspectionService {
  constructor(private readonly port: AuditInspectionPort) {}
  async list(selection: AuditSelection, query: Record<string, unknown>) {
    const allowed = new Set([
      "actorId",
      "from",
      "to",
      "locationId",
      "subjectType",
      "subjectId",
      "action",
      "reason",
      "before",
      "after",
      "requestId",
      "limit",
      "offset",
    ]);
    if (Object.keys(query).some((key) => !allowed.has(key)))
      throw new AuditInputError();
    const filters: AuditFilters = {};
    for (const key of ["actorId", "locationId", "subjectId"] as const)
      if (query[key] !== undefined) filters[key] = id(query[key]);
    for (const key of ["from", "to"] as const)
      if (query[key] !== undefined) filters[key] = instant(query[key]);
    if (filters.from && filters.to && filters.from >= filters.to)
      throw new AuditInputError();
    for (const key of [
      "subjectType",
      "action",
      "reason",
      "before",
      "after",
    ] as const) {
      const value = query[key];
      if (value !== undefined) {
        if (typeof value !== "string" || !value.trim() || value.length > 200)
          throw new AuditInputError();
        filters[key] = value;
      }
    }
    if (query.requestId !== undefined) {
      if (
        typeof query.requestId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          query.requestId,
        )
      )
        throw new AuditInputError();
      filters.requestId = query.requestId;
    }
    const page = (value: unknown, fallback: number, max: number) => {
      if (value === undefined) return fallback;
      if (
        typeof value !== "string" ||
        !/^(0|[1-9]\d{0,6})$/.test(value) ||
        Number(value) > max
      )
        throw new AuditInputError();
      return Number(value);
    };
    const limit = page(query.limit, 25, 100);
    const offset = page(query.offset, 0, 1000000);
    if (!limit) throw new AuditInputError();
    return {
      items: (await this.port.list(selection, filters, limit, offset)).map(dto),
    };
  }
  async detail(selection: AuditSelection, eventId: unknown) {
    const found = await this.port.detail(selection, id(eventId));
    if (!found) throw new AuditNotFound();
    return dto(found);
  }
}
