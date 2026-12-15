import { AppointmentInput } from "../domain/appointment/appointment";

export type AppointmentSelection = {
  token: string;
  tenant: string;
  location: string;
  request: string;
};

export type AppointmentFilter = {
  locationId?: string;
  from?: string;
  to?: string;
  limit: number;
  offset: number;
};

export interface AppointmentOperations {
  delete(
    selection: AppointmentSelection,
    id: string,
    version: string,
  ): Promise<unknown>;
  listDeleted(
    selection: AppointmentSelection,
    limit: number,
    offset: number,
  ): Promise<unknown>;
  deletedDetail(selection: AppointmentSelection, id: string): Promise<unknown>;
  restore(
    selection: AppointmentSelection,
    id: string,
    version: string,
  ): Promise<unknown>;
  list(
    selection: AppointmentSelection,
    filter: AppointmentFilter,
  ): Promise<unknown>;
  detail(selection: AppointmentSelection, id: string): Promise<unknown>;
  create(
    selection: AppointmentSelection,
    input: AppointmentInput,
  ): Promise<unknown>;
  update(
    selection: AppointmentSelection,
    id: string,
    version: string,
    input: AppointmentInput,
  ): Promise<unknown>;
  cancel(
    selection: AppointmentSelection,
    id: string,
    version: string,
  ): Promise<unknown>;
}
