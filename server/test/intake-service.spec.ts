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
    confirmCapture: jest.fn(),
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
  it("forwards only an explicit, normalized capture decision", () => {
    service.confirmCapture(selection, "3", {
      fieldName: "plate",
      decision: "corrected",
      assetId: "4",
      ocrCandidate: " AB-183-CD ",
      confirmedValue: " AB-123-CD ",
    });
    expect(port.confirmCapture).toHaveBeenCalledWith(selection, "3", {
      fieldName: "plate",
      decision: "corrected",
      assetId: "4",
      ocrCandidate: "AB-183-CD",
      confirmedValue: "AB-123-CD",
    });
    expect(() =>
      service.confirmCapture(selection, "3", {
        fieldName: "odometer",
        decision: "manual",
        confirmedValue: "2147483648",
      }),
    ).toThrow(IntakeInvalid);
    expect(() =>
      service.confirmCapture(selection, "3", {
        fieldName: "plate",
        decision: "confirmed",
        confirmedValue: "AB-123-CD",
        ocrCandidate: "AB-123-CD",
      }),
    ).toThrow(IntakeInvalid);
    expect(port.confirmCapture).toHaveBeenCalledTimes(1);
  });
});
