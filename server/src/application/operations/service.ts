import { AppointmentSelection } from "../../ports/appointment";
import {
  ChecklistEdit,
  FreeOperationEdit,
  OperationEdit,
  OperationPort,
} from "../../ports/operations";

export class OperationInvalid extends Error {}
export class OperationFailure extends Error {
  constructor(readonly kind: "forbidden" | "not_found" | "conflict") {
    super(kind);
  }
}

export const freeOperationTitleLimit = 120;
export const operationNoteLimit = 5000;

export function normalizeOperation(input: OperationEdit): {
  note: string | null;
} {
  if (
    !input ||
    input.title !== undefined ||
    (input.note != null &&
      (typeof input.note !== "string" ||
        input.note.length > operationNoteLimit))
  )
    throw new OperationInvalid();
  return { note: input.note?.trim() || null };
}

function requiredText(input: unknown, limit: number): string {
  if (typeof input !== "string") throw new OperationInvalid();
  const value = input.trim();
  if (!value || [...value].length > limit || value.includes("\0"))
    throw new OperationInvalid();
  return value;
}

export function normalizeFreeOperation(
  input: OperationEdit,
): FreeOperationEdit {
  return {
    title: requiredText(input?.title, freeOperationTitleLimit),
    note: requiredText(input?.note, operationNoteLimit),
  };
}

export function normalizeChecklist(input: ChecklistEdit): ChecklistEdit {
  if (
    !input ||
    !["pending", "done", "not_applicable"].includes(input.status) ||
    (input.notApplicableReason != null &&
      (typeof input.notApplicableReason !== "string" ||
        input.notApplicableReason.length > 5000)) ||
    (input.status === "not_applicable" && !input.notApplicableReason?.trim()) ||
    (input.status !== "not_applicable" && !!input.notApplicableReason?.trim())
  )
    throw new OperationInvalid();
  return {
    status: input.status,
    notApplicableReason: input.notApplicableReason?.trim() || null,
  };
}

export class OperationService {
  constructor(private readonly operations: OperationPort) {}
  list(s: AppointmentSelection, visitId: string) {
    return this.operations.list(s, visitId);
  }
  detail(s: AppointmentSelection, visitId: string, operationId: string) {
    return this.operations.detail(s, visitId, operationId);
  }
  create(
    s: AppointmentSelection,
    visitId: string,
    revisionId: string,
    input: OperationEdit,
  ) {
    return this.operations.create(
      s,
      visitId,
      revisionId,
      normalizeOperation(input),
    );
  }
  createFree(s: AppointmentSelection, visitId: string, input: OperationEdit) {
    return this.operations.createFree(
      s,
      visitId,
      normalizeFreeOperation(input),
    );
  }
  update(
    s: AppointmentSelection,
    visitId: string,
    operationId: string,
    version: string,
    input: OperationEdit,
  ) {
    return this.operations.update(
      s,
      visitId,
      operationId,
      version,
      input?.title === undefined
        ? normalizeOperation(input)
        : normalizeFreeOperation(input),
    );
  }
  updateItem(
    s: AppointmentSelection,
    visitId: string,
    operationId: string,
    operationVersion: string,
    itemId: string,
    itemVersion: string,
    input: ChecklistEdit,
  ) {
    return this.operations.updateItem(
      s,
      visitId,
      operationId,
      operationVersion,
      itemId,
      itemVersion,
      normalizeChecklist(input),
    );
  }
}
