import { BadRequestException } from "@nestjs/common";
import {
  associationHistoryFilter,
  visitHistoryFilter,
} from "../src/adapters/http/service-history/filters";

describe("service history filters", () => {
  it("bounds pages and normalizes visit instants without losing microseconds", () => {
    expect(visitHistoryFilter({})).toMatchObject({ limit: 25, offset: 0 });
    expect(
      visitHistoryFilter({
        limit: "100",
        offset: "1000000",
        locationId: "9223372036854775807",
        status: "closed",
        from: "2026-12-15T03:00:00.000001+03:00",
        to: "2026-12-15T00:00:00.000002Z",
      }),
    ).toEqual({
      limit: 100,
      offset: 1000000,
      locationId: "9223372036854775807",
      status: "closed",
      from: "2026-12-15T00:00:00.000001Z",
      to: "2026-12-15T00:00:00.000002Z",
    });
    expect(associationHistoryFilter({ state: "prior" })).toEqual({
      limit: 25,
      offset: 0,
      state: "prior",
    });
  });

  it.each([
    { limit: "0" },
    { limit: "101" },
    { offset: "1000001" },
    { offset: "01" },
    { status: "deleted" },
    { status: ["open", "closed"] },
    { locationId: "9223372036854775808" },
    { from: "2026-12-15T00:00:00" },
    { from: "2026-02-29T00:00:00Z" },
    { from: "2026-12-15T03:00:00.1+03:00", to: "2026-12-15T00:00:00.100000Z" },
    { from: "2026-12-15T00:00:00.123457Z", to: "2026-12-15T00:00:00.123456Z" },
    { includeDeleted: "true" },
  ])("rejects invalid visit query %j", (query) => {
    expect(() => visitHistoryFilter(query)).toThrow(BadRequestException);
  });

  it.each([
    { state: "" },
    { state: ["current", "prior"] },
    { from: "2026-12-15" },
  ])("rejects invalid association query %j", (query) => {
    expect(() => associationHistoryFilter(query)).toThrow(BadRequestException);
  });
});
