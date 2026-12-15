import { AppointmentSelection } from "./appointment";
import { VisitFilter } from "./visit";

export type HistorySubject = { kind: "customer" | "vehicle"; id: string };
export type AssociationFilter = Pick<VisitFilter, "limit" | "offset"> & {
  state?: "current" | "prior";
};

export type HistoryAssociation = {
  id: string;
  customerId: string;
  customerKind: "person" | "organization";
  customerName: string;
  customerDeleted: boolean;
  vehicleId: string;
  plate: string;
  vehicleDeleted: boolean;
  validFrom: string;
  validTo: string | null;
};

export type HistoryVisit = {
  id: string;
  version: string;
  locationId: string;
  locationName: string;
  customerId: string;
  customerDeleted: boolean;
  vehicleId: string;
  vehicleDeleted: boolean;
  customerName: string;
  plate: string;
  status: NonNullable<VisitFilter["status"]>;
  createdAt: string;
  closedAt: string | null;
};

export interface ServiceHistoryReader {
  visits(
    selection: AppointmentSelection,
    subject: HistorySubject,
    filter: VisitFilter,
  ): Promise<HistoryVisit[]>;
  associations(
    selection: AppointmentSelection,
    subject: HistorySubject,
    filter: AssociationFilter,
  ): Promise<HistoryAssociation[]>;
}
