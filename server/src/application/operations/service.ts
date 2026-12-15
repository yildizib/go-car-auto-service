import { AppointmentSelection } from "../../ports/appointment";
import {
  ChecklistEdit,
  FreeOperationEdit,
  OperationEdit,
  OperationPartChange,
  OperationPartEdit,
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
export const partTextLimit = 120;
export const partQuantityPattern = "^[0-9]{1,18}(\\.[0-9]{1,6})?$";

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

export function normalizeOperationPart(input: OperationPartEdit) {
  const name = requiredText(input.name, partTextLimit);
  const code = input.code?.trim() || null;
  if (code !== null) requiredText(code, partTextLimit);
  if (
    typeof input.quantity !== "string" ||
    !new RegExp(partQuantityPattern).test(input.quantity) ||
    !/[1-9]/.test(input.quantity)
  ) {
    throw new OperationInvalid();
  }
  return { name, code, quantity: input.quantity };
}

export function normalizeFreeOperation(
  input: OperationEdit,
): FreeOperationEdit {
  return {
    title: normalizeFreeOperationTitle(input?.title),
    note: requiredText(input?.note, operationNoteLimit),
  };
}

export function normalizeFreeOperationTitle(title: unknown): string {
  return requiredText(title, freeOperationTitleLimit);
}

export function normalizeFreeOperationUpdate(input: OperationEdit) {
  if (input.note === undefined) throw new OperationInvalid();
  return {
    title: normalizeFreeOperationTitle(input.title),
    note: input.note?.trim()
      ? requiredText(input.note, operationNoteLimit)
      : null,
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
  voidOperation(
    s: AppointmentSelection,
    visitId: string,
    operationId: string,
    version: string,
  ) {
    return this.operations.voidOperation(s, visitId, operationId, version);
  }
  listVoidedOperations(s: AppointmentSelection, limit: number, offset: number) {
    return this.operations.listVoidedOperations(s, limit, offset);
  }
  voidedOperation(s: AppointmentSelection, id: string) {
    return this.operations.voidedOperation(s, id);
  }
  restoreOperation(s: AppointmentSelection, id: string, version: string) {
    return this.operations.restoreOperation(s, id, version);
  }
  listVoidedParts(s: AppointmentSelection, limit: number, offset: number) {
    return this.operations.listVoidedParts(s, limit, offset);
  }
  voidedPart(s: AppointmentSelection, id: string) {
    return this.operations.voidedPart(s, id);
  }
  restorePart(s: AppointmentSelection, id: string, version: string) {
    return this.operations.restorePart(s, id, version);
  }
  listParts(
    selection: AppointmentSelection,
    visitId: string,
    operationId: string,
    limit: number,
    offset: number,
  ) {
    return this.operations.listParts(
      selection,
      visitId,
      operationId,
      limit,
      offset,
    );
  }

  changePart(
    selection: AppointmentSelection,
    visitId: string,
    operationId: string,
    change: OperationPartChange,
  ) {
    return this.operations.changePart(
      selection,
      visitId,
      operationId,
      change.kind === "void"
        ? change
        : { ...change, value: normalizeOperationPart(change.value) },
    );
  }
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
        : normalizeFreeOperationUpdate(input),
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
