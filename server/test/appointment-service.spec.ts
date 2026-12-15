import {
  AppointmentFailure,
  AppointmentService,
} from "../src/application/appointment/service";
import { AppointmentOperations } from "../src/ports/appointment";
import { AppointmentValidationError } from "../src/domain/appointment/appointment";

describe("appointment service", () => {
  const port: jest.Mocked<AppointmentOperations> = {
    list: jest.fn(),
    detail: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    cancel: jest.fn(),
    delete: jest.fn(),
    listDeleted: jest.fn(),
    deletedDetail: jest.fn(),
    restore: jest.fn(),
  };
  const service = new AppointmentService(port);
  const selection = {
    token: "token",
    tenant: "1",
    location: "2",
    request: "request",
  };
  const input = {
    contactName: " Alex ",
    contactPhone: " 123 ",
    reason: " Service ",
    scheduledAt: "2026-11-26T08:30:00.123456Z",
  };
  it("forwards trash scope, pagination and expected versions", () => {
    service.delete(selection, "3", "1");
    service.listDeleted(selection, 25, 0);
    service.deletedDetail(selection, "3");
    service.restore(selection, "3", "2");
    expect(port.delete).toHaveBeenCalledWith(selection, "3", "1");
    expect(port.listDeleted).toHaveBeenCalledWith(selection, 25, 0);
    expect(port.deletedDetail).toHaveBeenCalledWith(selection, "3");
    expect(port.restore).toHaveBeenCalledWith(selection, "3", "2");
  });
  it("normalizes booking writes and preserves the request scope and instant", () => {
    service.create(selection, input);
    service.update(selection, "3", "4", input);
    expect(port.create).toHaveBeenCalledWith(
      selection,
      expect.objectContaining({
        contactName: "Alex",
        scheduledAt: input.scheduledAt,
        customerId: null,
      }),
    );
    expect(port.update).toHaveBeenCalledWith(
      selection,
      "3",
      "4",
      expect.objectContaining({ reason: "Service" }),
    );
    expect(() => service.create(selection, { ...input, reason: " " })).toThrow(
      AppointmentValidationError,
    );
  });
  it("passes filters, IDs and versions to the scoped port", () => {
    const filter = { limit: 25, offset: 0 };
    service.list(selection, filter);
    service.detail(selection, "3");
    service.cancel(selection, "3", "4");
    expect(port.list).toHaveBeenCalledWith(selection, filter);
    expect(port.detail).toHaveBeenCalledWith(selection, "3");
    expect(port.cancel).toHaveBeenCalledWith(selection, "3", "4");
    expect(new AppointmentFailure("conflict").kind).toBe("conflict");
  });
});
