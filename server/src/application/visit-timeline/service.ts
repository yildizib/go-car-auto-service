import { AuditRecord } from "../../ports/audit-inspection";
import { AppointmentSelection } from "../../ports/appointment";
import { TimelineFilter, VisitTimelinePort } from "../../ports/visit-timeline";
import { VisitFailure, VisitInvalid } from "../visit/service";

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
    const actions = group(await this.port.list(selection, visitId, filter));
    return {
      items: actions.map(({ events, ...action }) => ({
        ...action,
        eventCount: events.length,
        eventTypes: events.map(({ action, subjectType }) => ({
          action,
          subjectType,
        })),
      })),
    };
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
