import {
  IntakeInvalid,
  IntakeService,
} from "../src/application/intake/service";
import { IntakeInput, IntakePort } from "../src/ports/intake";

const selection = {
  token: "token",
  tenant: "1",
  location: "2",
  request: "request",
};
const valid: IntakeInput = {
  customerId: "1",
  vehicleId: "2",
  complaint: "Repair",
  dropOff: { name: "A", phone: "123" },
  odometerKm: 0,
};
describe("intake validation", () => {
  const port: jest.Mocked<IntakePort> = {
    preview: jest.fn(),
    walkInPreview: jest.fn(),
    create: jest.fn(),
  };
  const service = new IntakeService(port);
  beforeEach(() => jest.clearAllMocks());
  it("passes valid direct and linked intake through", () => {
    service.create(selection, valid);
    service.create(selection, {
      ...valid,
      odometerKm: null,
      odometerUnavailableReason: "Unavailable",
      appointmentId: "3",
      appointmentVersion: "1",
    });
    expect(port.create).toHaveBeenCalledTimes(2);
  });
  it.each([
    { ...valid, complaint: " " },
    { ...valid, customerId: "0" },
    { ...valid, appointmentId: "3" },
    { ...valid, odometerKm: -1 },
    { ...valid, odometerKm: null },
    { ...valid, odometerUnavailableReason: "unknown" },
    { ...valid, dropOff: { name: "A", phone: " " } },
  ])("rejects incomplete or inconsistent intake", (input) => {
    expect(() => service.create(selection, input)).toThrow(IntakeInvalid);
    expect(port.create).not.toHaveBeenCalled();
  });
  it("validates preview identifiers", () => {
    expect(() => service.preview(selection, "0")).toThrow(IntakeInvalid);
    service.preview(selection, "1");
    expect(port.preview).toHaveBeenCalledWith(selection, "1");
    expect(() => service.walkInPreview(selection, "0", "2")).toThrow(
      IntakeInvalid,
    );
    expect(() => service.walkInPreview(selection, "1", "invalid")).toThrow(
      IntakeInvalid,
    );
    service.walkInPreview(selection, "1", "2");
    expect(port.walkInPreview).toHaveBeenCalledWith(selection, "1", "2");
  });
});
