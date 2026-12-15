import { VehicleInput } from "../domain/vehicle/vehicle";

export type VehicleSelection = {
  token: string;
  tenant: string;
  location: string;
  request: string;
};
export type VehicleAmendmentPreview = {
  id: string;
  version: string;
  currentVehicle: Required<VehicleInput>;
  proposedVehicle: Required<VehicleInput>;
};

export interface VehiclesPort {
  list(
    s: VehicleSelection,
    search: string,
    limit: number,
    offset: number,
  ): Promise<unknown[]>;
  detail(s: VehicleSelection, id: string): Promise<unknown>;
  create(
    s: VehicleSelection,
    input: VehicleInput,
    customerId: string,
  ): Promise<unknown>;
  update(
    s: VehicleSelection,
    id: string,
    version: string,
    input: VehicleInput,
  ): Promise<unknown>;
  associate(
    s: VehicleSelection,
    id: string,
    version: string,
    customerId: string,
  ): Promise<unknown>;
  previewAmendDelivered(
    s: VehicleSelection,
    id: string,
    version: string,
    input: Required<VehicleInput>,
  ): Promise<VehicleAmendmentPreview>;
  amendDelivered(
    s: VehicleSelection,
    id: string,
    version: string,
    input: Required<VehicleInput>,
    reason: string,
  ): Promise<unknown>;
}
