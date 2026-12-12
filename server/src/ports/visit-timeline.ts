import { AppointmentSelection } from "./appointment";
import { AuditRecord } from "./audit-inspection";

export type TimelineFilter = {
  from?: string;
  to?: string;
  limit: number;
  offset: number;
};

export interface VisitTimelinePort {
  list(
    selection: AppointmentSelection,
    visitId: string,
    filter: TimelineFilter,
  ): Promise<AuditRecord[]>;
  detail(
    selection: AppointmentSelection,
    visitId: string,
    requestId: string,
  ): Promise<AuditRecord[]>;
}
