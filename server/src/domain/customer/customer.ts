export type CustomerKind = "person" | "organization";

export type CustomerInput = {
  kind: CustomerKind;
  firstName?: string | null;
  lastName?: string | null;
  organizationName?: string | null;
  phone?: string | null;
  email?: string | null;
  nationalId?: string | null;
  taxId?: string | null;
  status: "active" | "inactive";
};

export type ContactInput = {
  fullName: string;
  phone: string;
  email?: string | null;
  isPrimary: boolean;
};

export class CustomerValidationError extends Error {}

function optional(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new CustomerValidationError();
  const trimmed = value.trim();
  if (trimmed.length > 500) throw new CustomerValidationError();
  return trimmed || null;
}

function required(value: unknown): string {
  const result = optional(value);
  if (result === null) throw new CustomerValidationError();
  return result;
}

export function normalizeCustomer(input: CustomerInput) {
  if (
    !input ||
    (input.kind !== "person" && input.kind !== "organization") ||
    (input.status !== "active" && input.status !== "inactive")
  )
    throw new CustomerValidationError();
  return {
    kind: input.kind,
    firstName: input.kind === "person" ? required(input.firstName) : null,
    lastName: input.kind === "person" ? required(input.lastName) : null,
    organizationName:
      input.kind === "organization" ? required(input.organizationName) : null,
    phone:
      input.kind === "person" ? required(input.phone) : optional(input.phone),
    email: optional(input.email),
    nationalId: optional(input.nationalId),
    taxId: optional(input.taxId),
    status: input.status,
  };
}

export function normalizeContact(input: ContactInput) {
  if (!input || typeof input.isPrimary !== "boolean")
    throw new CustomerValidationError();
  return {
    fullName: required(input.fullName),
    phone: required(input.phone),
    email: optional(input.email),
    isPrimary: input.isPrimary,
  };
}
