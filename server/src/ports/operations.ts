import { AppointmentSelection } from "./appointment";

export type ChecklistState = "pending" | "done" | "not_applicable";
export type ChecklistEdit = {
  status: ChecklistState;
  notApplicableReason?: string | null;
};
export type OperationEdit = { title?: string; note?: string | null };
export type FreeOperationEdit = { title: string; note: string };
export type OperationPartEdit = {
  name: string;
  code?: string | null;
  quantity: string;
};
export type OperationPartChange =
  | { kind: "add"; value: OperationPartEdit }
  | { kind: "edit"; id: string; version: string; value: OperationPartEdit }
  | { kind: "void"; id: string; version: string };

export interface OperationPort {
  voidOperation(
    selection: AppointmentSelection,
    visitId: string,
    operationId: string,
    version: string,
  ): Promise<unknown>;
  listVoidedOperations(
    selection: AppointmentSelection,
    limit: number,
    offset: number,
  ): Promise<unknown>;
  voidedOperation(
    selection: AppointmentSelection,
    id: string,
  ): Promise<unknown>;
  restoreOperation(
    selection: AppointmentSelection,
    id: string,
    version: string,
  ): Promise<unknown>;
  listVoidedParts(
    selection: AppointmentSelection,
    limit: number,
    offset: number,
  ): Promise<unknown>;
  voidedPart(selection: AppointmentSelection, id: string): Promise<unknown>;
  restorePart(
    selection: AppointmentSelection,
    id: string,
    version: string,
  ): Promise<unknown>;
  listParts(
    selection: AppointmentSelection,
    visitId: string,
    operationId: string,
    limit: number,
    offset: number,
  ): Promise<unknown>;
  changePart(
    selection: AppointmentSelection,
    visitId: string,
    operationId: string,
    change: OperationPartChange,
  ): Promise<unknown>;
  list(selection: AppointmentSelection, visitId: string): Promise<unknown>;
  detail(
    selection: AppointmentSelection,
    visitId: string,
    operationId: string,
  ): Promise<unknown>;
  create(
    selection: AppointmentSelection,
    visitId: string,
    revisionId: string,
    input: OperationEdit,
  ): Promise<unknown>;
  createFree(
    selection: AppointmentSelection,
    visitId: string,
    input: FreeOperationEdit,
  ): Promise<unknown>;
  update(
    selection: AppointmentSelection,
    visitId: string,
    operationId: string,
    version: string,
    input: OperationEdit,
  ): Promise<unknown>;
  updateItem(
    selection: AppointmentSelection,
    visitId: string,
    operationId: string,
    operationVersion: string,
    itemId: string,
    itemVersion: string,
    input: ChecklistEdit,
  ): Promise<unknown>;
}
