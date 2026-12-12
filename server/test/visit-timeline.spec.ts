import { VisitTimelineService } from "../src/application/visit-timeline/service";
import { VisitFailure, VisitInvalid } from "../src/application/visit/service";
import { AuditRecord } from "../src/ports/audit-inspection";

describe("visit timeline projection", () => {
  const requestId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const selection = {
    token: "token",
    tenant: "1",
    location: "2",
    request: "request",
  };
  const record: AuditRecord = {
    id: "4",
    tenantId: "1",
    locationId: "3",
    visitId: "9",
    supportSessionId: null,
    action: "visit.update_open",
    subjectType: "service_visit",
    subjectId: "9",
    actorNameSnapshot: "Former name",
    createdBy: "5",
    requestId,
    createdAt: "2026-01-02T00:00:00.123456Z",
    reason: "private reason",
    beforeData: {
      status: "open",
      odometer_km: 10,
      phone: "secret",
      nested: { status: "closed" },
    },
    afterData: {
      status: "closed",
      odometer_km: 11,
      complaint: "private",
      token: "secret",
    },
  };
  const port = { list: jest.fn(), detail: jest.fn() };
  const service = new VisitTimelineService(port);
  beforeEach(() => jest.resetAllMocks());

  it("groups request events and exposes only allowlisted fields and snapshots", async () => {
    const second = {
      ...record,
      id: "3",
      action: "handover.create",
      beforeData: { status: "private status", odometer_km: -1 },
    };
    port.list.mockResolvedValue({ records: [record, second], next: null });
    port.detail.mockResolvedValue([record, second]);
    const filter = { limit: 25 };
    await expect(service.list(selection, "9", filter)).resolves.toEqual({
      items: [
        {
          requestId,
          createdAt: record.createdAt,
          actorName: "Former name",
          eventCount: 2,
          eventTypes: [
            { action: "visit.update_open", subjectType: "service_visit" },
            { action: "handover.create", subjectType: "service_visit" },
          ],
        },
      ],
      nextCursor: null,
    });
    expect(port.list).toHaveBeenCalledWith(selection, "9", filter);
    const detail = await service.detail(selection, "9", requestId);
    expect(detail.events).toEqual([
      {
        id: "4",
        action: "visit.update_open",
        subjectType: "service_visit",
        createdAt: record.createdAt,
        actorName: "Former name",
        before: { status: "open", odometerKm: 10 },
        after: { status: "closed", odometerKm: 11 },
      },
      {
        id: "3",
        action: "handover.create",
        subjectType: "service_visit",
        createdAt: record.createdAt,
        actorName: "Former name",
        before: {},
        after: { status: "closed", odometerKm: 11 },
      },
    ]);
    expect(JSON.stringify(detail)).not.toMatch(
      /private|secret|phone|reason|nested|createdBy/,
    );
  });

  it("returns an empty list and rejects malformed or missing detail", async () => {
    port.list.mockResolvedValue({ records: [], next: null });
    port.detail.mockResolvedValue([]);
    await expect(service.list(selection, "9", { limit: 1 })).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    await expect(
      service.detail(selection, "9", "invalid"),
    ).rejects.toBeInstanceOf(VisitInvalid);
    expect(port.detail).not.toHaveBeenCalled();
    await expect(
      service.detail(selection, "9", requestId),
    ).rejects.toBeInstanceOf(VisitFailure);
  });

  it("preserves microseconds and bigint IDs in a bound cursor", async () => {
    const position = {
      createdAt: "2026-01-02T00:00:00.123456Z",
      eventId: "9007199254740993",
    };
    port.list.mockResolvedValueOnce({ records: [record], next: position });
    const first = await service.listWithCursor(selection, "9", {
      limit: 1,
      from: "2026-01-01T00:00:00.000Z",
    });
    expect(first.nextCursor).toBeTruthy();
    port.list.mockResolvedValueOnce({ records: [], next: null });
    await service.listWithCursor(
      selection,
      "9",
      { limit: 1, from: "2026-01-01T00:00:00.000Z" },
      first.nextCursor!,
    );
    expect(port.list).toHaveBeenLastCalledWith(selection, "9", {
      limit: 1,
      from: "2026-01-01T00:00:00.000Z",
      cursor: position,
    });
    expect(() =>
      service.listWithCursor(selection, "10", { limit: 1 }, first.nextCursor!),
    ).toThrow(VisitInvalid);
  });
});
