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
export interface IntakePort {
  preview(selection: AppointmentSelection, id: string): Promise<unknown>;
  walkInPreview(
    selection: AppointmentSelection,
    customerId: string,
    vehicleId: string,
  ): Promise<unknown>;
  create(selection: AppointmentSelection, input: IntakeInput): Promise<unknown>;
}
