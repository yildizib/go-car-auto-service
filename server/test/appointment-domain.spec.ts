import {
  AppointmentStateError,
  AppointmentValidationError,
  normalizeAppointment,
  requireScheduled,
} from "../src/domain/appointment/appointment";

describe("appointment domain", () => {
  const input = {
    contactName: "  Alex  ",
    contactPhone: " 123 ",
    reason: " Service ",
    plateHint: " GB / 42 ",
    scheduledAt: "2026-11-26T08:30:00.123456Z",
  };
  it("normalizes booking details without requiring master records or losing precision", () => {
    expect(normalizeAppointment(input)).toEqual({
      contactName: "Alex",
      contactPhone: "123",
      reason: "Service",
      plateHint: "GB / 42",
      customerId: null,
      vehicleId: null,
      scheduledAt: "2026-11-26T08:30:00.123456Z",
    });
  });
  it("keeps optional references and rejects malformed or blank required values", () => {
    expect(
      normalizeAppointment({ ...input, customerId: "12", vehicleId: "34" }),
    ).toEqual(expect.objectContaining({ customerId: "12", vehicleId: "34" }));
    for (const bad of [
      { ...input, contactName: " " },
      { ...input, contactPhone: "" },
      { ...input, reason: " " },
      { ...input, scheduledAt: "" },
      { ...input, plateHint: 42 },
    ])
      expect(() =>
        normalizeAppointment(bad as unknown as typeof input),
      ).toThrow(AppointmentValidationError);
  });
  it("only permits ordinary mutations while scheduled", () => {
    expect(() => requireScheduled("scheduled")).not.toThrow();
    for (const status of ["canceled", "converted"] as const)
      expect(() => requireScheduled(status)).toThrow(AppointmentStateError);
  });
});
