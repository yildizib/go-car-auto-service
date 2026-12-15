export type VehicleInput = {
  plate: string;
  plateCountry?: string | null;
  vin?: string | null;
  make?: string | null;
  model?: string | null;
  status: "active" | "inactive";
};

export class VehicleValidationError extends Error {}

function optional(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.includes("\0"))
    throw new VehicleValidationError();
  const trimmed = value.trim();
  return trimmed || null;
}

export function normalizeVehicle(input: VehicleInput) {
  if (!input || (input.status !== "active" && input.status !== "inactive"))
    throw new VehicleValidationError();
  const plate = optional(input.plate);
  if (!plate) throw new VehicleValidationError();
  return {
    plate,
    plateCountry: optional(input.plateCountry),
    vin: optional(input.vin),
    make: optional(input.make),
    model: optional(input.model),
    status: input.status,
  };
}
