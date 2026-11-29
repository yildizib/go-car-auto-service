export type AppointmentInput = {
  contactName: string;
  contactPhone: string;
  reason: string;
  plateHint?: string | null;
  customerId?: string | null;
  vehicleId?: string | null;
  scheduledAt: string;
};

export type AppointmentStatus = "scheduled" | "canceled" | "converted";

export class AppointmentValidationError extends Error {}
export class AppointmentStateError extends Error {}

function required(value: unknown): string {
  if (typeof value !== "string" || !value.trim())
    throw new AppointmentValidationError();
  return value.trim();
}

function optional(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new AppointmentValidationError();
  return value.trim() || null;
}

// Time and IDs are validated by the transport scalar boundary. In particular,
// do not convert scheduledAt to Date here: Date discards microseconds.
export function normalizeAppointment(input: AppointmentInput) {
  if (!input) throw new AppointmentValidationError();
  return {
    contactName: required(input.contactName),
    contactPhone: required(input.contactPhone),
    reason: required(input.reason),
    plateHint: optional(input.plateHint),
    customerId: optional(input.customerId),
    vehicleId: optional(input.vehicleId),
    scheduledAt: required(input.scheduledAt),
  };
}

export function requireScheduled(status: AppointmentStatus): void {
  if (status !== "scheduled") throw new AppointmentStateError();
}
