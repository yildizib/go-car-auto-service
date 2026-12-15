import { ContactInput, CustomerInput } from "../domain/customer/customer";

export type CustomerSelection = {
  token: string;
  tenant: string;
  location: string;
  request: string;
};

export interface CustomerOperations {
  delete(s: CustomerSelection, id: string, version: string): Promise<unknown>;
  listDeleted(
    s: CustomerSelection,
    limit: number,
    offset: number,
  ): Promise<unknown[]>;
  deletedDetail(s: CustomerSelection, id: string): Promise<unknown>;
  restore(s: CustomerSelection, id: string, version: string): Promise<unknown>;
  list(
    s: CustomerSelection,
    search: string,
    limit: number,
    offset: number,
  ): Promise<unknown[]>;
  detail(s: CustomerSelection, id: string): Promise<unknown>;
  create(
    s: CustomerSelection,
    input: CustomerInput,
    contact?: ContactInput,
  ): Promise<unknown>;
  update(
    s: CustomerSelection,
    id: string,
    version: string,
    input: CustomerInput,
  ): Promise<unknown>;
  saveContact(
    s: CustomerSelection,
    customerId: string,
    input: ContactInput,
    existing?: { id: string; version: string },
  ): Promise<unknown>;
}
