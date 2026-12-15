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
  delete(s: AppointmentSelection, id: string, version: string) {
    return this.operations.delete(s, id, version);
  }
  listDeleted(s: AppointmentSelection, limit: number, offset: number) {
    return this.operations.listDeleted(s, limit, offset);
  }
  deletedDetail(s: AppointmentSelection, id: string) {
    return this.operations.deletedDetail(s, id);
  }
  restore(s: AppointmentSelection, id: string, version: string) {
    return this.operations.restore(s, id, version);
  }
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
