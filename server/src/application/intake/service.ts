import { AppointmentSelection } from "../../ports/appointment";
import { IntakeInput, IntakePort } from "../../ports/intake";

export class IntakeInvalid extends Error {}
export class IntakeFailure extends Error {
  constructor(readonly kind: "forbidden" | "not_found" | "conflict") {
    super(kind);
  }
}
const id = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[1-9][0-9]{0,18}$/.test(value) &&
  BigInt(value) <= 9223372036854775807n;
const required = (value: unknown, max: number): value is string =>
  typeof value === "string" && !!value.trim() && value.length <= max;
const optional = (value: unknown, max: number) =>
  value == null || (typeof value === "string" && value.length <= max);
export class IntakeService {
  constructor(private readonly port: IntakePort) {}
  preview(s: AppointmentSelection, appointmentId: string) {
    if (!id(appointmentId)) throw new IntakeInvalid();
    return this.port.preview(s, appointmentId);
  }
  walkInPreview(
    s: AppointmentSelection,
    customerId: string,
    vehicleId: string,
  ) {
    if (!id(customerId) || !id(vehicleId)) throw new IntakeInvalid();
    return this.port.walkInPreview(s, customerId, vehicleId);
  }
  create(s: AppointmentSelection, value: IntakeInput) {
    if (
      !value ||
      !id(value.customerId) ||
      !id(value.vehicleId) ||
      !required(value.complaint, 5000) ||
      !value.dropOff ||
      !required(value.dropOff.name, 500) ||
      !required(value.dropOff.phone, 500) ||
      !optional(value.dropOff.nationalId, 500) ||
      !optional(value.dropOff.email, 500) ||
      (value.appointmentId == null) !== (value.appointmentVersion == null) ||
      (value.appointmentId != null && !id(value.appointmentId)) ||
      (value.appointmentVersion != null && !id(value.appointmentVersion)) ||
      !(value.odometerKm == null
        ? required(value.odometerUnavailableReason, 5000)
        : Number.isInteger(value.odometerKm) &&
          value.odometerKm >= 0 &&
          value.odometerKm <= 2147483647 &&
          value.odometerUnavailableReason == null)
    )
      throw new IntakeInvalid();
    return this.port.create(s, value);
  }
}
