import {
  normalizeVisitEdit,
  normalizeVisitLifecycle,
  VisitFailure,
  VisitInvalid,
  VisitService,
} from "../src/application/visit/service";
import { VisitOperations } from "../src/ports/visit";

describe("visit edit validation", () => {
  it("normalizes complaint and unavailable reason", () => {
    expect(
      normalizeVisitEdit({
        complaint: " noise ",
        odometerUnavailableReason: " broken ",
      }),
    ).toEqual({
      complaint: "noise",
      odometerKm: null,
      odometerUnavailableReason: "broken",
    });
    expect(normalizeVisitEdit({ complaint: "noise", odometerKm: 0 })).toEqual({
      complaint: "noise",
      odometerKm: 0,
      odometerUnavailableReason: null,
    });
  });
  it.each([
    { complaint: " ", odometerKm: 1 },
    { complaint: "noise" },
    { complaint: "noise", odometerKm: -1 },
    { complaint: "noise", odometerKm: 1.5 },
    { complaint: "noise", odometerKm: 2147483648 },
    { complaint: "noise", odometerKm: 1, odometerUnavailableReason: "broken" },
  ])("rejects invalid edit %#", (input) => {
    expect(() => normalizeVisitEdit(input)).toThrow(VisitInvalid);
  });
  it("forwards only normalized editable fields", async () => {
    const update = jest.fn().mockResolvedValue({});
    const service = new VisitService({ update } as unknown as VisitOperations);
    const selection = {
      token: "token",
      tenant: "1",
      location: "2",
      request: "request",
    };
    await service.update(selection, "3", "4", {
      complaint: " noise ",
      odometerKm: 1,
    });
    expect(update).toHaveBeenCalledWith(selection, "3", "4", {
      complaint: "noise",
      odometerKm: 1,
      odometerUnavailableReason: null,
    });
  });
  it("preserves read selection, filters, and repository results", async () => {
    const items = [{ id: "3" }];
    const detailResult = { id: "3", handovers: [] };
    const list = jest.fn().mockResolvedValue(items);
    const detail = jest.fn().mockResolvedValue(detailResult);
    const service = new VisitService({
      list,
      detail,
      update: jest.fn(),
      finalize: jest.fn(),
      transfer: jest.fn(),
    });
    const selection = {
      token: "token",
      tenant: "1",
      location: "2",
      request: "request",
    };
    const filter = { locationId: "4", limit: 25, offset: 50 };
    await expect(service.list(selection, filter)).resolves.toBe(items);
    expect(list).toHaveBeenCalledWith(selection, filter);
    await expect(service.detail(selection, "3")).resolves.toBe(detailResult);
    expect(detail).toHaveBeenCalledWith(selection, "3");
    const unavailable = new VisitFailure("not_found");
    detail.mockRejectedValueOnce(unavailable);
    await expect(service.detail(selection, "3")).rejects.toBe(unavailable);
  });
});

describe("visit lifecycle validation", () => {
  it("normalizes pickup and cancellation without adding client metadata", async () => {
    const finalize = jest.fn().mockResolvedValue({});
    const service = new VisitService({
      finalize,
    } as unknown as VisitOperations);
    const selection = {
      token: "token",
      tenant: "1",
      location: "2",
      request: "request",
    };
    const name = "🚙".repeat(200);
    await service.finalize(selection, "3", "4", {
      kind: "close",
      resultSummary: " Done ",
      pickupName: ` ${name} `,
    });
    expect(finalize).toHaveBeenCalledWith(selection, "3", "4", {
      kind: "close",
      resultSummary: "Done",
      pickupName: name,
      pendingItemsReason: null,
    });
    expect(
      normalizeVisitLifecycle({
        kind: "cancel",
        reason: " Customer canceled ",
      }),
    ).toEqual({ kind: "cancel", reason: "Customer canceled" });
  });

  it("rejects invalid lengths, blank text, NUL, and nontext values", () => {
    for (const reason of [" ", "Broken\0part", "a".repeat(5001), 0]) {
      expect(() =>
        normalizeVisitLifecycle({ kind: "cancel", reason: reason as string }),
      ).toThrow(VisitInvalid);
    }
    expect(() =>
      normalizeVisitLifecycle({
        kind: "close",
        resultSummary: "Done",
        pickupName: "🚙".repeat(201),
        pendingItemsReason: "Part on order",
      }),
    ).toThrow(VisitInvalid);
    expect(
      normalizeVisitLifecycle({
        kind: "close",
        resultSummary: "Done",
        pickupName: "Collector",
        pendingItemsReason: " Part on order ",
      }),
    ).toMatchObject({ pendingItemsReason: "Part on order" });
  });
});
