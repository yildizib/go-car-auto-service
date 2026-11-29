import {
  AuditInputError,
  AuditInspectionService,
  AuditNotFound,
} from "../src/application/audit-inspection/service";
import {
  AuditInspectionPort,
  AuditRecord,
} from "../src/ports/audit-inspection";
import { auditInstant } from "../src/domain/audit-inspection/instant";

describe("audit inspection service", () => {
  it("validates offsets and preserves microseconds", () => {
    expect(auditInstant("2026-01-01T03:00:00.123456+03:00")).toBe(
      "2026-01-01T00:00:00.123456Z",
    );
    expect(auditInstant("2026-02-30T00:00:00Z")).toBeNull();
    expect(auditInstant("2026-01-01T00:00:00+14:01")).toBeNull();
  });
  const selection = {
    token: "token",
    tenant: "1",
    location: "2",
    requestId: "request",
  };
  const record: AuditRecord = {
    id: "4",
    tenantId: "1",
    locationId: null,
    visitId: null,
    supportSessionId: null,
    action: "update",
    subjectType: "customer",
    subjectId: "5",
    beforeData: { password_hash: "hidden", name: "old" },
    afterData: { nested: { refresh_token: "hidden", name: "new" } },
    reason: null,
    actorNameSnapshot: "Admin",
    requestId: "a0000000-0000-4000-8000-000000000000",
    createdAt: "2026-01-01T00:00:00.000000Z",
    createdBy: "8",
  };
  const port: jest.Mocked<AuditInspectionPort> = {
    list: jest.fn().mockResolvedValue([record]),
    detail: jest.fn().mockResolvedValue(record),
  };
  const service = new AuditInspectionService(port);
  beforeEach(() => jest.clearAllMocks());

  it("validates filters and produces a redacted DTO", async () => {
    const result = await service.list(selection, {
      actorId: "8",
      limit: "5",
      offset: "0",
    });
    expect(port.list).toHaveBeenCalledWith(selection, { actorId: "8" }, 5, 0);
    expect(result.items[0]).toMatchObject({
      beforeData: { name: "old" },
      afterData: { nested: { name: "new" } },
      createdAt: "2026-01-01T00:00:00.000000Z",
    });
    expect(result.items[0]).not.toHaveProperty("tenantId");
  });
  it("rejects invalid IDs, bounds, unknown filters and dates", async () => {
    for (const query of [
      { actorId: "01" },
      { limit: "0" },
      { offset: "-1" },
      { ignored: "x" },
      { from: "yesterday" },
      { requestId: "bad" },
    ]) {
      await expect(service.list(selection, query)).rejects.toBeInstanceOf(
        AuditInputError,
      );
    }
    expect(port.list).not.toHaveBeenCalled();
  });
  it("does not return a missing event", async () => {
    port.detail.mockResolvedValueOnce(null);
    await expect(service.detail(selection, "9")).rejects.toBeInstanceOf(
      AuditNotFound,
    );
  });
});
