import {
  normalizeChecklist,
  normalizeFreeOperation,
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

  it("requires bounded title and note for free work and trims before measuring", () => {
    const title = "🔧".repeat(120);
    const note = "n".repeat(5000);
    expect(
      normalizeFreeOperation({ title: ` ${title}\n`, note: ` ${note} ` }),
    ).toEqual({ title, note });
    for (const input of [
      { note },
      { title },
      { title: " \t ", note },
      { title, note: "\n " },
      { title, note: null },
      { title: `${title}!`, note },
      { title, note: `${note}!` },
      { title, note: "bad\0text" },
    ]) {
      expect(() => normalizeFreeOperation(input)).toThrow(OperationInvalid);
    }
    expect(() => normalizeOperation({ title, note })).toThrow(OperationInvalid);
  });

  it("forwards normalized writes, identifiers and versions to the port", () => {
    const operations = {
      list: jest.fn(),
      detail: jest.fn(),
      create: jest.fn(),
      createFree: jest.fn(),
      update: jest.fn(),
      updateItem: jest.fn(),
      listParts: jest.fn(),
      changePart: jest.fn(),
      listVoidedParts: jest.fn(),
      voidedPart: jest.fn(),
      restorePart: jest.fn(),
      voidOperation: jest.fn(),
      listVoidedOperations: jest.fn(),
      voidedOperation: jest.fn(),
      restoreOperation: jest.fn(),
    };
    const service = new OperationService(operations);
    const selection = {} as AppointmentSelection;
    service.voidOperation(selection, "1", "2", "3");
    service.listVoidedOperations(selection, 25, 0);
    service.voidedOperation(selection, "2");
    service.restoreOperation(selection, "2", "4");
    expect(operations.voidOperation).toHaveBeenCalledWith(
      selection,
      "1",
      "2",
      "3",
    );
    expect(operations.listVoidedOperations).toHaveBeenCalledWith(
      selection,
      25,
      0,
    );
    expect(operations.voidedOperation).toHaveBeenCalledWith(selection, "2");
    expect(operations.restoreOperation).toHaveBeenCalledWith(
      selection,
      "2",
      "4",
    );
    service.listVoidedParts(selection, 25, 0);
    service.voidedPart(selection, "8");
    service.restorePart(selection, "8", "9");
    expect(operations.listVoidedParts).toHaveBeenCalledWith(selection, 25, 0);
    expect(operations.voidedPart).toHaveBeenCalledWith(selection, "8");
    expect(operations.restorePart).toHaveBeenCalledWith(selection, "8", "9");
    service.list(selection, "1");
    service.detail(selection, "1", "2");
    service.create(selection, "1", "3", { note: " note " });
    service.update(selection, "1", "2", "4", { note: " note " });
    service.createFree(selection, "1", { title: " Repair ", note: " note " });
    service.update(selection, "1", "2", "4", {
      title: " Repair ",
      note: " note ",
    });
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
    const free = { title: "Repair", note: "note" };
    expect(operations.createFree).toHaveBeenCalledWith(selection, "1", free);
    expect(operations.update).toHaveBeenCalledWith(
      selection,
      "1",
      "2",
      "4",
      free,
    );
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
