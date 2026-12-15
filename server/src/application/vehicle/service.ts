import {
  normalizeVehicle,
  VehicleInput,
  VehicleValidationError,
} from "../../domain/vehicle/vehicle";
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
  delete(s: VehicleSelection, id: string, version: string) {
    return this.port.delete(s, id, version);
  }
  listDeleted(s: VehicleSelection, limit: number, offset: number) {
    return this.port.listDeleted(s, limit, offset);
  }
  deletedDetail(s: VehicleSelection, id: string) {
    return this.port.deletedDetail(s, id);
  }
  restore(s: VehicleSelection, id: string, version: string) {
    return this.port.restore(s, id, version);
  }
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
  previewAmendDelivered(
    s: VehicleSelection,
    id: string,
    version: string,
    input: VehicleInput,
  ) {
    return this.port.previewAmendDelivered(
      s,
      id,
      version,
      normalizeVehicle(input),
    );
  }
  amendDelivered(
    s: VehicleSelection,
    id: string,
    version: string,
    input: VehicleInput,
    reason: string,
  ) {
    if (typeof reason !== "string") throw new VehicleValidationError();
    const normalizedReason = reason.trim();
    if (
      !normalizedReason ||
      normalizedReason.includes("\0") ||
      [...normalizedReason].length > 5000
    )
      throw new VehicleValidationError();
    return this.port.amendDelivered(
      s,
      id,
      version,
      normalizeVehicle(input),
      normalizedReason,
    );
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
