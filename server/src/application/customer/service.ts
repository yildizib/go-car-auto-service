import {
  ContactInput,
  CustomerInput,
  CustomerValidationError,
  normalizeContact,
  normalizeCustomer,
} from "../../domain/customer/customer";
import { CustomerOperations, CustomerSelection } from "../../ports/customer";

export class CustomerFailure extends Error {
  constructor(
    readonly kind: "forbidden" | "not_found" | "conflict",
    message = "",
  ) {
    super(message);
  }
}

export class CustomerService {
  constructor(private readonly operations: CustomerOperations) {}
  delete(s: CustomerSelection, id: string, version: string) {
    return this.operations.delete(s, id, version);
  }
  listDeleted(s: CustomerSelection, limit: number, offset: number) {
    return this.operations.listDeleted(s, limit, offset);
  }
  deletedDetail(s: CustomerSelection, id: string) {
    return this.operations.deletedDetail(s, id);
  }
  restore(s: CustomerSelection, id: string, version: string) {
    return this.operations.restore(s, id, version);
  }

  list(s: CustomerSelection, search: string, limit: number, offset: number) {
    return this.operations.list(s, search, limit, offset);
  }
  detail(s: CustomerSelection, id: string) {
    return this.operations.detail(s, id);
  }
  create(s: CustomerSelection, input: CustomerInput, contact?: ContactInput) {
    const value = normalizeCustomer(input);
    const normalizedContact = contact ? normalizeContact(contact) : undefined;
    if (value.kind === "organization" && !normalizedContact?.isPrimary)
      throw new CustomerValidationError();
    return this.operations.create(s, value, normalizedContact);
  }
  update(
    s: CustomerSelection,
    id: string,
    version: string,
    input: CustomerInput,
  ) {
    // Omitted sensitive values mean "leave unchanged", not "clear".
    const normalized = normalizeCustomer(input);
    return this.operations.update(s, id, version, {
      ...normalized,
      nationalId:
        input.nationalId === undefined ? undefined : normalized.nationalId,
      taxId: input.taxId === undefined ? undefined : normalized.taxId,
    });
  }
  saveContact(
    s: CustomerSelection,
    customerId: string,
    input: ContactInput,
    existing?: { id: string; version: string },
  ) {
    return this.operations.saveContact(
      s,
      customerId,
      normalizeContact(input),
      existing,
    );
  }
}
