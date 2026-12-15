import { CustomerService } from "../src/application/customer/service";
import { CustomerValidationError } from "../src/domain/customer/customer";
import { CustomerOperations } from "../src/ports/customer";

describe("customer use cases", () => {
  const operations: jest.Mocked<CustomerOperations> = {
    list: jest.fn(),
    detail: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    saveContact: jest.fn(),
    delete: jest.fn(),
    listDeleted: jest.fn(),
    deletedDetail: jest.fn(),
    restore: jest.fn(),
  };
  const service = new CustomerService(operations);
  const selection = {
    token: "token",
    tenant: "1",
    location: "2",
    request: "request",
  };
  beforeEach(() => jest.clearAllMocks());
  it("passes trash scope, pagination and versions to the customer port", () => {
    service.delete(selection, "3", "1");
    service.listDeleted(selection, 25, 0);
    service.deletedDetail(selection, "3");
    service.restore(selection, "3", "2");
    expect(operations.delete).toHaveBeenCalledWith(selection, "3", "1");
    expect(operations.listDeleted).toHaveBeenCalledWith(selection, 25, 0);
    expect(operations.deletedDetail).toHaveBeenCalledWith(selection, "3");
    expect(operations.restore).toHaveBeenCalledWith(selection, "3", "2");
  });
  it("rejects organizations without a primary contact", () => {
    expect(() =>
      service.create(selection, {
        kind: "organization",
        organizationName: "Acme",
        status: "active",
      }),
    ).toThrow(CustomerValidationError);
    expect(operations.create).not.toHaveBeenCalled();
  });
  it("normalizes writes and preserves omitted sensitive fields", () => {
    service.create(
      selection,
      { kind: "organization", organizationName: " Acme ", status: "active" },
      { fullName: " A ", phone: " 1 ", isPrimary: true },
    );
    expect(operations.create).toHaveBeenCalledWith(
      selection,
      expect.objectContaining({ organizationName: "Acme" }),
      expect.objectContaining({ fullName: "A", phone: "1" }),
    );
    service.update(selection, "1", "2", {
      kind: "person",
      firstName: "A",
      lastName: "B",
      phone: "1",
      status: "active",
    });
    expect(operations.update).toHaveBeenCalledWith(
      selection,
      "1",
      "2",
      expect.objectContaining({ nationalId: undefined, taxId: undefined }),
    );
  });
  it("delegates reads and normalizes contacts", () => {
    service.list(selection, "Ada", 25, 0);
    service.detail(selection, "1");
    service.saveContact(
      selection,
      "1",
      { fullName: " A ", phone: " 1 ", isPrimary: false },
      { id: "2", version: "3" },
    );
    expect(operations.list).toHaveBeenCalledWith(selection, "Ada", 25, 0);
    expect(operations.detail).toHaveBeenCalledWith(selection, "1");
    expect(operations.saveContact).toHaveBeenCalledWith(
      selection,
      "1",
      expect.objectContaining({ fullName: "A" }),
      { id: "2", version: "3" },
    );
  });
});
