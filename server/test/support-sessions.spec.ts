import { newSessionToken } from "../src/domain/staff-auth/password";
import {
  SupportSessionInputError,
  SupportSessionsService,
  SupportSummaryUnavailable,
} from "../src/application/support-sessions/service";
import { SupportReadPort } from "../src/ports/support-read";
import {
  SupportSessionUnauthorized,
  SupportSessionsPort,
} from "../src/ports/support-sessions";

const access = {
  token: newSessionToken(),
  requestId: "d76e3e0b-2d58-4df6-bd21-8faeecddba02",
};
const record = {
  id: "1",
  tenantId: "2",
  reason: "Investigate",
  createdAt: "2026-01-01T00:00:00.000Z",
  expiresAt: "2026-01-01T00:15:00.000Z",
  endedAt: null,
};
const summary = {
  id: "2",
  name: "Garage",
  status: "active",
  defaultLocale: "en",
};
function setup() {
  const sessions: SupportSessionsPort = {
    list: jest.fn().mockResolvedValue([record]),
    open: jest.fn().mockResolvedValue(record),
    end: jest.fn().mockResolvedValue(record),
  };
  const reads: SupportReadPort = {
    readTenantSummary: jest.fn().mockResolvedValue(summary),
  };
  return {
    sessions,
    reads,
    service: new SupportSessionsService(sessions, reads),
  };
}
it("validates and delegates bounded lifecycle operations", async () => {
  const { sessions, service } = setup();
  expect(await service.list(access)).toEqual([record]);
  expect(sessions.list).toHaveBeenCalledWith(access, { limit: 25, offset: 0 });
  await service.list(access, "2", "100", "1000000");
  expect(sessions.list).toHaveBeenLastCalledWith(access, {
    tenantId: "2",
    limit: 100,
    offset: 1000000,
  });
  expect(
    await service.open(access, {
      tenantId: "2",
      reason: " Investigate ",
      durationMinutes: 60,
    }),
  ).toEqual(record);
  expect(sessions.open).toHaveBeenCalledWith(access, {
    tenantId: "2",
    reason: "Investigate",
    durationMinutes: 60,
  });
  expect(await service.end(access, "1")).toEqual(record);
});
it("rejects malformed access, identifiers, filters, reason and duration", () => {
  const { sessions, service } = setup();
  expect(() => service.list({ ...access, token: "bad" })).toThrow(
    SupportSessionUnauthorized,
  );
  expect(() => service.list({ ...access, requestId: "bad" })).toThrow(
    SupportSessionUnauthorized,
  );
  for (const id of ["0", "01", "9223372036854775808", "x"]) {
    expect(() => service.list(access, id)).toThrow(SupportSessionInputError);
    expect(() => service.end(access, id)).toThrow(SupportSessionInputError);
  }
  for (const [limit, offset] of [
    ["0", "0"],
    ["101", "0"],
    ["25", "1000001"],
    ["01", "0"],
  ]) {
    expect(() => service.list(access, undefined, limit, offset)).toThrow(
      SupportSessionInputError,
    );
  }
  for (const input of [
    { tenantId: "2", reason: " ", durationMinutes: 1 },
    { tenantId: "2", reason: "x".repeat(1001), durationMinutes: 1 },
    { tenantId: "2", reason: "bad\nreason", durationMinutes: 1 },
    { tenantId: "2", reason: "reason", durationMinutes: 0 },
    { tenantId: "2", reason: "reason", durationMinutes: 61 },
    { tenantId: "2", reason: "reason", durationMinutes: 1.5 },
  ])
    expect(() => service.open(access, input)).toThrow(SupportSessionInputError);
  expect(sessions.open).not.toHaveBeenCalled();
});
it("uses the audited read port and never returns a result on read failure", async () => {
  const { reads, service } = setup();
  expect(await service.summary(access, "1")).toEqual(summary);
  expect(reads.readTenantSummary).toHaveBeenCalledWith({
    accessToken: access.token,
    supportSessionId: "1",
    requestId: access.requestId,
  });
  jest
    .mocked(reads.readTenantSummary)
    .mockRejectedValueOnce(new Error("sensitive audit failure"));
  await expect(service.summary(access, "1")).rejects.toBeInstanceOf(
    SupportSummaryUnavailable,
  );
  await expect(service.summary(access, "0")).rejects.toBeInstanceOf(
    SupportSessionInputError,
  );
});
