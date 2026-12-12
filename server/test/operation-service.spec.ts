import {
  normalizeChecklist,
  normalizeOperation,
  OperationFailure,
  OperationInvalid,
  OperationService,
} from "../src/application/operations/service";
import { OperationPort } from "../src/ports/operations";
import { AppointmentSelection } from "../src/ports/appointment";

describe("operation application contract", () => {
  it("normalizes notes and not-applicable reasons", () => {
    expect(normalizeOperation({ note: "  oil  " })).toEqual({ note: "oil" });
    expect(normalizeOperation({ note: " " })).toEqual({ note: null });
    expect(
      normalizeChecklist({
        status: "not_applicable",
        notApplicableReason: "  missing  ",
      }),
    ).toEqual({ status: "not_applicable", notApplicableReason: "missing" });
    expect(normalizeChecklist({ status: "pending" })).toEqual({
      status: "pending",
      notApplicableReason: null,
    });
  });

  it("rejects invalid state, missing or incompatible reason and oversized input", () => {
    expect(() =>
      normalizeChecklist({
        status: "not_applicable",
        notApplicableReason: "  ",
      }),
    ).toThrow(OperationInvalid);
    expect(() =>
      normalizeChecklist({ status: "done", notApplicableReason: "reason" }),
    ).toThrow(OperationInvalid);
    expect(() => normalizeChecklist({ status: "unknown" as never })).toThrow(
      OperationInvalid,
    );
    expect(() =>
      normalizeChecklist({
        status: "done",
        notApplicableReason: "x".repeat(5001),
      }),
    ).toThrow(OperationInvalid);
    expect(() => normalizeOperation({ note: "x".repeat(5001) })).toThrow(
      OperationInvalid,
    );
  });

  it("does not call persistence for invalid state", () => {
    const updateItem = jest.fn();
    const service = new OperationService({
      updateItem,
    } as unknown as OperationPort);
    expect(() =>
      service.updateItem({} as AppointmentSelection, "1", "2", "1", "3", "1", {
        status: "not_applicable",
      }),
    ).toThrow(OperationInvalid);
    expect(updateItem).not.toHaveBeenCalled();
  });

  it("forwards normalized writes, identifiers and versions to the port", () => {
    const operations = {
      list: jest.fn(),
      detail: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateItem: jest.fn(),
    };
    const service = new OperationService(operations);
    const selection = {} as AppointmentSelection;
    service.list(selection, "1");
    service.detail(selection, "1", "2");
    service.create(selection, "1", "3", { note: " note " });
    service.update(selection, "1", "2", "4", { note: " note " });
    service.updateItem(selection, "1", "2", "4", "5", "6", {
      status: "not_applicable",
      notApplicableReason: " reason ",
    });
    expect(operations.list).toHaveBeenCalledWith(selection, "1");
    expect(operations.detail).toHaveBeenCalledWith(selection, "1", "2");
    expect(operations.create).toHaveBeenCalledWith(selection, "1", "3", {
      note: "note",
    });
    expect(operations.update).toHaveBeenCalledWith(selection, "1", "2", "4", {
      note: "note",
    });
    expect(operations.updateItem).toHaveBeenCalledWith(
      selection,
      "1",
      "2",
      "4",
      "5",
      "6",
      {
        status: "not_applicable",
        notApplicableReason: "reason",
      },
    );
    expect(new OperationFailure("conflict").kind).toBe("conflict");
  });
});
