import { CustomerFailure } from "../src/application/customer/service";
import { EntityManager } from "typeorm";
import { CustomerRepository } from "../src/adapters/persistence/customer/customer.repository";
import { CustomerEntity } from "../src/adapters/persistence/orm/customer.entity";
import { CustomerContactEntity } from "../src/adapters/persistence/orm/customer-contact.entity";
import { getVerifiedRepository } from "../src/adapters/persistence/orm/tenant-scope";
import {
  lockTenantAdministration,
  permissionAllowed,
  permissionWriteContext,
} from "../src/adapters/persistence/permissions/orm-permission-security";

jest.mock("../src/adapters/persistence/orm/tenant-scope", () => ({
  getVerifiedRepository: jest.fn(),
}));
jest.mock(
  "../src/adapters/persistence/permissions/orm-permission-security",
  () => ({
    lockTenantAdministration: jest.fn(),
    permissionAllowed: jest.fn(),
    permissionWriteContext: jest.fn(),
  }),
);

describe("customer repository", () => {
  const manager = {} as EntityManager;
  const customers = {
    findOne: jest.fn(),
    findOneBy: jest.fn(),
    save: jest.fn(),
    create: jest.fn(),
  };
  const contacts = {
    find: jest.fn(),
    findOneBy: jest.fn(),
    save: jest.fn(),
    create: jest.fn(),
  };
  const input = {
    kind: "person" as const,
    firstName: "A",
    lastName: "B",
    phone: "1",
    status: "active" as const,
  };
  beforeEach(() => {
    jest.resetAllMocks();
    jest
      .mocked(getVerifiedRepository)
      .mockImplementation((_manager, target) => {
        if (target === CustomerEntity) return customers as never;
        if (target === CustomerContactEntity) return contacts as never;
        throw new Error("unexpected entity");
      });
    jest.mocked(permissionWriteContext).mockResolvedValue({
      tenant: "1",
      actor: "3",
      eventTime: new Date("2026-01-01T00:00:00Z"),
      action: "customer.update",
    });
    jest.mocked(permissionAllowed).mockResolvedValue(true);
    customers.save.mockImplementation(async (x) => x);
    contacts.find.mockResolvedValue([]);
  });
  it("serializes permission checks and rejects stale edits", async () => {
    customers.findOne.mockResolvedValue({ id: "8", version: "2" });
    await expect(
      new CustomerRepository(manager, "4").update("8", "1", input),
    ).rejects.toMatchObject({
      kind: "conflict",
    } satisfies Partial<CustomerFailure>);
    expect(lockTenantAdministration).toHaveBeenCalledWith(manager, "1");
    expect(permissionAllowed).toHaveBeenCalledWith(
      manager,
      "customer.update",
      "4",
    );
    expect(customers.save).not.toHaveBeenCalled();
  });
  it("denies a revoked permission before loading a record", async () => {
    jest.mocked(permissionAllowed).mockResolvedValue(false);
    await expect(
      new CustomerRepository(manager, "4").update("8", "1", input),
    ).rejects.toMatchObject({
      kind: "forbidden",
    } satisfies Partial<CustomerFailure>);
    expect(customers.findOne).not.toHaveBeenCalled();
  });
  it("preserves omitted sensitive identifiers and never returns them", async () => {
    customers.findOne.mockResolvedValue({
      id: "8",
      version: "2",
      nationalId: "private",
      taxId: "tax",
    });
    const result = await new CustomerRepository(manager, "4").update(
      "8",
      "2",
      input,
    );
    expect(customers.save).toHaveBeenCalledWith(
      expect.objectContaining({
        nationalId: "private",
        taxId: "tax",
        version: "3",
        updatedBy: "3",
      }),
    );
    expect(result).not.toHaveProperty("nationalId");
    expect(result).not.toHaveProperty("taxId");
  });
});
