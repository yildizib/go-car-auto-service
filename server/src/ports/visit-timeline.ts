import { AppointmentSelection } from "./appointment";
import { AuditRecord } from "./audit-inspection";

export type TimelineFilter = {
  from?: string;
  to?: string;
  limit: number;
  cursor?: TimelinePosition;
};

export type TimelinePosition = { createdAt: string; eventId: string };
export type TimelinePage = {
  records: AuditRecord[];
  next: TimelinePosition | null;
};

export interface VisitTimelinePort {
  list(
    selection: AppointmentSelection,
    visitId: string,
    filter: TimelineFilter,
  ): Promise<TimelinePage>;
  detail(
    selection: AppointmentSelection,
    visitId: string,
    requestId: string,
  ): Promise<AuditRecord[]>;
}
