import {
  normalizeVehicle,
  VehicleValidationError,
} from "../src/domain/vehicle/vehicle";

describe("vehicle input", () => {
  it("accepts a foreign free-text plate and an absent VIN", () => {
    expect(
      normalizeVehicle({ plate: "  AB-12 / XY  ", status: "active" }),
    ).toEqual({
      plate: "AB-12 / XY",
      plateCountry: null,
      vin: null,
      make: null,
      model: null,
      status: "active",
    });
  });
  it("trims optional fields without transforming plate or VIN", () => {
    expect(
      normalizeVehicle({
        plate: "A 1",
        plateCountry: " GB ",
        vin: " a b ",
        make: " ",
        model: " Model ",
        status: "inactive",
      }),
    ).toEqual({
      plate: "A 1",
      plateCountry: "GB",
      vin: "a b",
      make: null,
      model: "Model",
      status: "inactive",
    });
  });
  it("rejects missing plates, invalid status and invalid fields", () => {
    for (const input of [
      { plate: "  ", status: "active" },
      { plate: "x", status: "other" },
      { plate: "x", status: "active", vin: 1 },
    ]) {
      expect(() =>
        normalizeVehicle(input as Parameters<typeof normalizeVehicle>[0]),
      ).toThrow(VehicleValidationError);
    }
  });
});
