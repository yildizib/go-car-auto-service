import {
  AppointmentInput,
  normalizeAppointment,
} from "../../domain/appointment/appointment";
import {
  AppointmentFilter,
  AppointmentOperations,
  AppointmentSelection,
} from "../../ports/appointment";

export class AppointmentFailure extends Error {
  constructor(
    readonly kind: "forbidden" | "not_found" | "conflict",
    message = "",
  ) {
    super(message);
  }
}

export class AppointmentService {
  constructor(private readonly operations: AppointmentOperations) {}
  list(selection: AppointmentSelection, filter: AppointmentFilter) {
    return this.operations.list(selection, filter);
  }
  detail(selection: AppointmentSelection, id: string) {
    return this.operations.detail(selection, id);
  }
  create(selection: AppointmentSelection, input: AppointmentInput) {
    return this.operations.create(selection, normalizeAppointment(input));
  }
  update(
    selection: AppointmentSelection,
    id: string,
    version: string,
    input: AppointmentInput,
  ) {
    return this.operations.update(
      selection,
      id,
      version,
      normalizeAppointment(input),
    );
  }
  cancel(selection: AppointmentSelection, id: string, version: string) {
    return this.operations.cancel(selection, id, version);
  }
}
