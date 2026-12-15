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
