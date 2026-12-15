import { AppointmentSelection } from "./appointment";

export type IntakeInput = {
  customerId: string;
  vehicleId: string;
  complaint: string;
  odometerKm?: number | null;
  odometerUnavailableReason?: string | null;
  dropOff: {
    name: string;
    phone: string;
    nationalId?: string | null;
    email?: string | null;
  };
  appointmentId?: string | null;
  appointmentVersion?: string | null;
};
export const intakeCaptureFields = ["plate", "vin", "odometer"] as const;
export const intakeCaptureDecisions = [
  "manual",
  "confirmed",
  "corrected",
] as const;
export type IntakeCaptureInput = {
  fieldName: (typeof intakeCaptureFields)[number];
  decision: (typeof intakeCaptureDecisions)[number];
  confirmedValue: string;
  ocrCandidate?: string | null;
  assetId?: string | null;
};
export type ConfirmedIntakeCapture = Required<IntakeCaptureInput> & {
  id: string;
  visitId: string;
  createdAt: string;
  createdBy: string;
};
export interface IntakePort {
  preview(selection: AppointmentSelection, id: string): Promise<unknown>;
  walkInPreview(
    selection: AppointmentSelection,
    customerId: string,
    vehicleId: string,
  ): Promise<unknown>;
  create(selection: AppointmentSelection, input: IntakeInput): Promise<unknown>;
  confirmCapture(
    selection: AppointmentSelection,
    visitId: string,
    input: Required<IntakeCaptureInput>,
  ): Promise<ConfirmedIntakeCapture>;
}
