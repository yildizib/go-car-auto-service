import { AuditRecord } from "../../ports/audit-inspection";
import { AppointmentSelection } from "../../ports/appointment";
import { TimelineFilter, VisitTimelinePort } from "../../ports/visit-timeline";
import { VisitFailure, VisitInvalid } from "../visit/service";
import { auditInstant } from "../../domain/audit-inspection/instant";

function decodeCursor(
  value: string,
  selection: AppointmentSelection,
  visitId: string,
  filter: TimelineFilter,
) {
  try {
    if (value.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(value))
      throw new Error();
    const bytes = Buffer.from(value, "base64url");
    if (bytes.toString("base64url") !== value) throw new Error();
    const item: unknown = JSON.parse(bytes.toString("utf8"));
    if (!item || typeof item !== "object" || Array.isArray(item))
      throw new Error();
    const v = item as Record<string, unknown>;
    if (
      Object.keys(v).sort().join(",") !==
        "eventId,from,tenant,to,visitId,createdAt"
          .split(",")
          .sort()
          .join(",") ||
      v.tenant !== selection.tenant ||
      v.visitId !== visitId ||
      v.from !== (filter.from ?? null) ||
      v.to !== (filter.to ?? null) ||
      typeof v.createdAt !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(v.createdAt) ||
      auditInstant(v.createdAt) !== v.createdAt ||
      typeof v.eventId !== "string" ||
      !/^[1-9]\d{0,18}$/.test(v.eventId) ||
      BigInt(v.eventId) > 9223372036854775807n
    )
      throw new Error();
    return { createdAt: v.createdAt, eventId: v.eventId };
  } catch {
    throw new VisitInvalid();
  }
}

// Only enumerated, non-personal values may leave the audit stream. Never copy
// arbitrary JSON keys or free text into the ordinary staff projection.
function fields(data: AuditRecord["beforeData"]): Record<string, unknown> {
  if (!data || Array.isArray(data)) return {};
  const result: Record<string, unknown> = {};
  if (
    typeof data.status === "string" &&
    [
      "open",
      "closed",
      "canceled",
      "pending",
      "done",
      "not_applicable",
      "in_progress",
      "completed",
    ].includes(data.status)
  )
    result.status = data.status;
  if (
    typeof data.odometer_km === "number" &&
    Number.isInteger(data.odometer_km) &&
    data.odometer_km >= 0 &&
    data.odometer_km <= 2147483647
  )
    result.odometerKm = data.odometer_km;
  return result;
}

function group(records: AuditRecord[]) {
  const actions = new Map<
    string,
    {
      requestId: string;
      createdAt: string;
      actorName: string;
      events: {
        id: string;
        action: string;
        subjectType: string;
        createdAt: string;
        actorName: string;
        before: Record<string, unknown>;
        after: Record<string, unknown>;
      }[];
    }
  >();
  for (const event of records) {
    let action = actions.get(event.requestId);
    if (!action) {
      action = {
        requestId: event.requestId,
        createdAt: event.createdAt,
        actorName: event.actorNameSnapshot,
        events: [],
      };
      actions.set(event.requestId, action);
    }
    action.events.push({
      id: event.id,
      action: event.action,
      subjectType: event.subjectType,
      createdAt: event.createdAt,
      actorName: event.actorNameSnapshot,
      before: fields(event.beforeData),
      after: fields(event.afterData),
    });
  }
  return [...actions.values()];
}

export class VisitTimelineService {
  constructor(private readonly port: VisitTimelinePort) {}

  async list(
    selection: AppointmentSelection,
    visitId: string,
    filter: TimelineFilter,
  ) {
    const page = await this.port.list(selection, visitId, filter);
    const actions = group(page.records);
    return {
      items: actions.map(({ events, ...action }) => ({
        ...action,
        eventCount: events.length,
        eventTypes: events.map(({ action, subjectType }) => ({
          action,
          subjectType,
        })),
      })),
      nextCursor: page.next
        ? Buffer.from(
            JSON.stringify({
              tenant: selection.tenant,
              visitId,
              from: filter.from ?? null,
              to: filter.to ?? null,
              ...page.next,
            }),
          ).toString("base64url")
        : null,
    };
  }

  listWithCursor(
    selection: AppointmentSelection,
    visitId: string,
    filter: TimelineFilter,
    cursor?: string,
  ) {
    return this.list(selection, visitId, {
      ...filter,
      cursor:
        cursor === undefined
          ? undefined
          : decodeCursor(cursor, selection, visitId, filter),
    });
  }

  async detail(
    selection: AppointmentSelection,
    visitId: string,
    requestId: string,
  ) {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        requestId,
      )
    )
      throw new VisitInvalid();
    const actions = group(
      await this.port.detail(selection, visitId, requestId),
    );
    if (!actions.length) throw new VisitFailure("not_found");
    return actions[0];
  }
}
