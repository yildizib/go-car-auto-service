import {
  CustomerValidationError,
  normalizeContact,
  normalizeCustomer,
} from "../src/domain/customer/customer";

describe("customer validation", () => {
  it("requires a person name and phone, preserving optional identifiers", () => {
    expect(
      normalizeCustomer({
        kind: "person",
        firstName: " Ada ",
        lastName: " Lovelace ",
        phone: " 123 ",
        status: "active",
        nationalId: " id ",
      }),
    ).toMatchObject({
      firstName: "Ada",
      lastName: "Lovelace",
      phone: "123",
      nationalId: "id",
      taxId: null,
    });
    expect(() =>
      normalizeCustomer({
        kind: "person",
        firstName: " ",
        lastName: "Name",
        phone: "1",
        status: "active",
      }),
    ).toThrow(CustomerValidationError);
  });

  it("requires an organization name and a complete contact", () => {
    expect(
      normalizeCustomer({
        kind: "organization",
        organizationName: " Company ",
        status: "active",
      }).organizationName,
    ).toBe("Company");
    expect(() =>
      normalizeCustomer({
        kind: "organization",
        organizationName: " ",
        status: "active",
      }),
    ).toThrow(CustomerValidationError);
    expect(() =>
      normalizeContact({ fullName: "Jane", phone: " ", isPrimary: true }),
    ).toThrow(CustomerValidationError);
    expect(
      normalizeContact({ fullName: " Jane ", phone: " 123 ", isPrimary: true }),
    ).toEqual({ fullName: "Jane", phone: "123", email: null, isPrimary: true });
  });
});
