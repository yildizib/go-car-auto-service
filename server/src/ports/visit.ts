import { AppointmentSelection } from "./appointment";

export type VisitFilter = {
  locationId?: string;
  status?: "open" | "closed" | "canceled";
  from?: string;
  to?: string;
  limit: number;
  offset: number;
};

export type VisitEdit = {
  complaint: string;
  odometerKm?: number | null;
  odometerUnavailableReason?: string | null;
};

export type VisitLifecycle =
  | {
      kind: "close";
      resultSummary: string;
      pickupName: string;
      pendingItemsReason?: string | null;
    }
  | { kind: "cancel"; reason: string };

export interface VisitOperations {
  list(selection: AppointmentSelection, filter: VisitFilter): Promise<unknown>;
  detail(selection: AppointmentSelection, id: string): Promise<unknown>;
  update(
    selection: AppointmentSelection,
    id: string,
    version: string,
    input: VisitEdit,
  ): Promise<unknown>;
  finalize(
    selection: AppointmentSelection,
    id: string,
    version: string,
    input: VisitLifecycle,
  ): Promise<unknown>;
}
