import {
  appointmentInstant,
  decimalId,
  pagination,
  requireVersion,
  serializeId,
  utcInstant,
} from "../src/adapters/http/contracts/scalars";
describe("API contract scalars", () => {
  it("preserves bigint IDs and rejects invalid values", () => {
    expect(decimalId("9007199254740993")).toBe("9007199254740993");
    for (const value of [
      9007199254740993n,
      9223372036854775807n,
      "9007199254740993",
    ]) {
      const output = serializeId(value);
      expect(JSON.parse(JSON.stringify({ id: output })).id).toBe(
        value.toString(),
      );
    }
    for (const value of [0n, -1n, 9223372036854775808n, 42, "01"])
      expect(() => serializeId(value)).toThrow();
    expect(decimalId("9223372036854775807")).toBe("9223372036854775807");
    for (const value of [
      0,
      Number.MAX_SAFE_INTEGER,
      "0",
      "01",
      "-1",
      "9223372036854775808",
      "1e3",
    ])
      expect(() => decimalId(value)).toThrow();
    expect(() =>
      requireVersion("9007199254740993", "9007199254740993"),
    ).not.toThrow();
    try {
      requireVersion("2", "3");
      throw new Error("expected conflict");
    } catch (error) {
      expect((error as { getStatus: () => number }).getStatus()).toBe(409);
    }
  });
  it("validates offset, calendar and UTC output", () => {
    expect(appointmentInstant("2026-11-26T11:30:00+03:00")).toBe(
      "2026-11-26T08:30:00.000Z",
    );
    expect(appointmentInstant("2026-11-26T11:30:00.123456+03:00")).toBe(
      "2026-11-26T08:30:00.123456Z",
    );
    expect(appointmentInstant("2026-11-26T11:30:00.1+03:00")).toBe(
      "2026-11-26T08:30:00.100Z",
    );
    expect(utcInstant("2026-11-26T11:30:00.123456+03:00")).toBe(
      "2026-11-26T08:30:00.123456Z",
    );
    expect(utcInstant(new Date("2026-11-26T08:30:00Z"))).toBe(
      "2026-11-26T08:30:00.000Z",
    );
    for (const input of [
      "2026-11-26T11:30:00",
      "2026-11-26T11:30:00.1234567+03:00",
      "2026-02-29T12:00:00Z",
      "2026-01-01T00:00:00+14:01",
      "2026-01-01T24:00:00Z",
    ])
      expect(() => appointmentInstant(input)).toThrow();
  });
  it("bounds pagination", () => {
    expect(pagination(undefined, undefined)).toEqual({ limit: 25, offset: 0 });
    expect(pagination("100", "12")).toEqual({ limit: 100, offset: 12 });
    for (const [limit, offset] of [
      ["0", "0"],
      ["101", "0"],
      ["1", "-1"],
      ["1", "1000001"],
    ])
      expect(() => pagination(limit, offset)).toThrow();
  });
});
