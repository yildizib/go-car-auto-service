import {
  VehicleFailure,
  VehicleService,
} from "../src/application/vehicle/service";
import { VehicleValidationError } from "../src/domain/vehicle/vehicle";
import { VehiclesPort } from "../src/ports/vehicle";

describe("vehicle service", () => {
  const port: jest.Mocked<VehiclesPort> = {
    list: jest.fn(),
    detail: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    associate: jest.fn(),
  };
  const service = new VehicleService(port);
  const selection = {
    token: "token",
    tenant: "1",
    location: "2",
    request: "request",
  };
  const input = { plate: "  EU 1 ", status: "active" as const };
  it("validates and normalizes writes before invoking the port", () => {
    expect(() =>
      service.create(selection, { ...input, plate: " " }, "3"),
    ).toThrow(VehicleValidationError);
    service.create(selection, input, "3");
    service.update(selection, "4", "1", input);
    expect(port.create).toHaveBeenCalledWith(
      selection,
      expect.objectContaining({ plate: "EU 1", vin: null }),
      "3",
    );
    expect(port.update).toHaveBeenCalledWith(
      selection,
      "4",
      "1",
      expect.objectContaining({ plate: "EU 1" }),
    );
  });
  it("passes the authenticated selection for reads and links", () => {
    service.list(selection, "EU", 25, 0);
    service.detail(selection, "4");
    service.associate(selection, "4", "1", "3");
    expect(port.list).toHaveBeenCalledWith(selection, "EU", 25, 0);
    expect(port.detail).toHaveBeenCalledWith(selection, "4");
    expect(port.associate).toHaveBeenCalledWith(selection, "4", "1", "3");
    expect(new VehicleFailure("conflict").kind).toBe("conflict");
  });
});
