import { AppointmentSelection } from "../../ports/appointment";
import {
  intakeCaptureDecisions,
  intakeCaptureFields,
  IntakeCaptureInput,
  IntakeInput,
  IntakePort,
} from "../../ports/intake";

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
  confirmCapture(
    s: AppointmentSelection,
    visitId: string,
    input: IntakeCaptureInput,
  ) {
    if (
      !id(visitId) ||
      !input ||
      !intakeCaptureFields.includes(input.fieldName) ||
      !intakeCaptureDecisions.includes(input.decision) ||
      !required(input.confirmedValue, 500) ||
      (input.ocrCandidate != null && !required(input.ocrCandidate, 500)) ||
      (input.assetId != null && !id(input.assetId))
    )
      throw new IntakeInvalid();
    const confirmedValue = input.confirmedValue.trim();
    const ocrCandidate = input.ocrCandidate?.trim() ?? null;
    const assetId = input.assetId ?? null;
    if (
      confirmedValue.includes("\0") ||
      ocrCandidate?.includes("\0") ||
      (input.fieldName === "odometer" &&
        (!/^(0|[1-9][0-9]{0,9})$/.test(confirmedValue) ||
          Number(confirmedValue) > 2147483647)) ||
      (input.decision === "manual"
        ? ocrCandidate !== null
        : ocrCandidate === null ||
          assetId === null ||
          (input.decision === "confirmed") !==
            (ocrCandidate === confirmedValue))
    )
      throw new IntakeInvalid();
    return this.port.confirmCapture(s, visitId, {
      fieldName: input.fieldName,
      decision: input.decision,
      confirmedValue,
      ocrCandidate,
      assetId,
    });
  }
}
