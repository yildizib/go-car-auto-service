import { StaffContextService } from "../../../application/staff-context/service";
import { ContactInput, CustomerInput } from "../../../domain/customer/customer";
import { CustomerOperations, CustomerSelection } from "../../../ports/customer";
import { ScopedDataSource } from "../orm/runtime-sources";
import { withStaffContextRead } from "../staff-context/read";
import { withStaffContextWrite } from "../staff-context/write";
import { CustomerRepository } from "./customer.repository";

export class ScopedCustomers implements CustomerOperations {
  constructor(
    private readonly context: StaffContextService,
    private readonly source: ScopedDataSource<"tenant">,
  ) {}
  private read<T>(
    s: CustomerSelection,
    work: (repo: CustomerRepository) => Promise<T>,
  ) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      (manager) => work(new CustomerRepository(manager, s.location)),
    );
  }
  private write<T>(
    s: CustomerSelection,
    action: string,
    work: (repo: CustomerRepository) => Promise<T>,
  ) {
    return withStaffContextWrite(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      action,
      (manager, verifySession) =>
        work(new CustomerRepository(manager, s.location, verifySession)),
    );
  }
  delete(s: CustomerSelection, id: string, version: string) {
    return this.write(s, "customer.delete", (repo) => repo.delete(id, version));
  }
  listDeleted(s: CustomerSelection, limit: number, offset: number) {
    return this.read(s, (repo) => repo.listDeleted(limit, offset));
  }
  deletedDetail(s: CustomerSelection, id: string) {
    return this.read(s, (repo) => repo.deletedDetail(id));
  }
  restore(s: CustomerSelection, id: string, version: string) {
    return this.write(s, "customer.restore", (repo) =>
      repo.restore(id, version),
    );
  }
  list(s: CustomerSelection, search: string, limit: number, offset: number) {
    return this.read(s, (repo) => repo.list(search, limit, offset));
  }
  detail(s: CustomerSelection, id: string) {
    return this.read(s, (repo) => repo.detail(id));
  }
  create(s: CustomerSelection, input: CustomerInput, contact?: ContactInput) {
    return this.write(s, "customer.create", (repo) =>
      repo.create(input, contact),
    );
  }
  update(
    s: CustomerSelection,
    id: string,
    version: string,
    input: CustomerInput,
  ) {
    return this.write(s, "customer.update", (repo) =>
      repo.update(id, version, input),
    );
  }
  saveContact(
    s: CustomerSelection,
    id: string,
    input: ContactInput,
    existing?: { id: string; version: string },
  ) {
    return this.write(
      s,
      existing ? "customer.contact.update" : "customer.contact.create",
      (repo) => repo.saveContact(id, input, existing),
    );
  }
}
