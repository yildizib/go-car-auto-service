import { AppointmentSelection } from "../../ports/appointment";
import {
  VisitAmendment,
  VisitEdit,
  VisitClose,
  VisitFilter,
  VisitLifecycle,
  VisitOperations,
  VisitTransfer,
} from "../../ports/visit";

export class VisitInvalid extends Error {}
export class VisitFailure extends Error {
  constructor(readonly kind: "forbidden" | "not_found" | "conflict") {
    super(kind);
  }
}

function lifecycleText(text: string, max: number): string {
  if (typeof text !== "string") throw new VisitInvalid();
  const value = text.trim();
  if (!value || value.includes("\0") || [...value].length > max)
    throw new VisitInvalid();
  return value;
}

export function normalizeVisitLifecycle(input: VisitLifecycle): VisitLifecycle {
  if (input.kind === "cancel") {
    return { kind: "cancel", reason: lifecycleText(input.reason, 5000) };
  }
  return { kind: "close", ...normalizeClose(input) };
}

function normalizeClose(input: VisitClose): VisitClose {
  return {
    resultSummary: lifecycleText(input.resultSummary, 5000),
    pickupName: lifecycleText(input.pickupName, 200),
    pendingItemsReason:
      input.pendingItemsReason == null
        ? null
        : lifecycleText(input.pendingItemsReason, 5000),
  };
}

export function normalizeVisitEdit(input: VisitEdit): VisitEdit {
  if (
    !input ||
    typeof input.complaint !== "string" ||
    !input.complaint.trim() ||
    input.complaint.length > 5000 ||
    !(input.odometerKm == null
      ? typeof input.odometerUnavailableReason === "string" &&
        !!input.odometerUnavailableReason.trim() &&
        input.odometerUnavailableReason.length <= 5000
      : Number.isInteger(input.odometerKm) &&
        input.odometerKm >= 0 &&
        input.odometerKm <= 2147483647 &&
        input.odometerUnavailableReason == null)
  )
    throw new VisitInvalid();
  return {
    complaint: input.complaint.trim(),
    odometerKm: input.odometerKm ?? null,
    odometerUnavailableReason: input.odometerUnavailableReason?.trim() || null,
  };
}

export class VisitService {
  constructor(private readonly operations: VisitOperations) {}
  list(selection: AppointmentSelection, filter: VisitFilter) {
    return this.operations.list(selection, filter);
  }
  detail(selection: AppointmentSelection, id: string) {
    return this.operations.detail(selection, id);
  }
  update(
    selection: AppointmentSelection,
    id: string,
    version: string,
    input: VisitEdit,
  ) {
    return this.operations.update(
      selection,
      id,
      version,
      normalizeVisitEdit(input),
    );
  }

  finalize(
    selection: AppointmentSelection,
    id: string,
    version: string,
    input: VisitLifecycle,
  ) {
    return this.operations.finalize(
      selection,
      id,
      version,
      normalizeVisitLifecycle(input),
    );
  }
  transfer(
    selection: AppointmentSelection,
    id: string,
    version: string,
    input: VisitTransfer,
  ) {
    if (input.destinationLocationId === selection.location)
      throw new VisitInvalid();
    const intake = normalizeVisitEdit(input.intake);
    return this.operations.transfer(selection, id, version, {
      ...normalizeClose(input),
      destinationLocationId: input.destinationLocationId,
      reason: lifecycleText(input.reason, 5000),
      intake: {
        ...intake,
        complaint: lifecycleText(intake.complaint, 5000),
        odometerUnavailableReason:
          intake.odometerUnavailableReason == null
            ? null
            : lifecycleText(intake.odometerUnavailableReason, 5000),
        dropOffName: lifecycleText(input.intake.dropOffName, 500),
        dropOffPhone: lifecycleText(input.intake.dropOffPhone, 500),
      },
    });
  }
  amendClosed(
    selection: AppointmentSelection,
    id: string,
    version: string,
    input: VisitAmendment,
  ) {
    return this.operations.amendClosed(selection, id, version, {
      resultSummary: lifecycleText(input.resultSummary, 5000),
      reason: lifecycleText(input.reason, 5000),
    });
  }
  previewAmendClosed(
    selection: AppointmentSelection,
    id: string,
    version: string,
    resultSummary: string,
  ) {
    return this.operations.previewAmendClosed(
      selection,
      id,
      version,
      lifecycleText(resultSummary, 5000),
    );
  }
}
