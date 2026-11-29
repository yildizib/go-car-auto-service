import { normalizeVehicle, VehicleInput } from "../../domain/vehicle/vehicle";
import { VehicleSelection, VehiclesPort } from "../../ports/vehicle";

export class VehicleFailure extends Error {
  constructor(
    readonly kind: "forbidden" | "not_found" | "conflict",
    message = "",
  ) {
    super(message);
  }
}

export class VehicleService {
  constructor(private readonly port: VehiclesPort) {}
  list(s: VehicleSelection, search: string, limit: number, offset: number) {
    return this.port.list(s, search, limit, offset);
  }
  detail(s: VehicleSelection, id: string) {
    return this.port.detail(s, id);
  }
  create(s: VehicleSelection, input: VehicleInput, customerId: string) {
    return this.port.create(s, normalizeVehicle(input), customerId);
  }
  update(
    s: VehicleSelection,
    id: string,
    version: string,
    input: VehicleInput,
  ) {
    return this.port.update(s, id, version, normalizeVehicle(input));
  }
  associate(
    s: VehicleSelection,
    id: string,
    version: string,
    customerId: string,
  ) {
    return this.port.associate(s, id, version, customerId);
  }
}
