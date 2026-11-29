import { StaffContextService } from "../../../application/staff-context/service";
import { AppointmentSelection } from "../../../ports/appointment";
import { VisitEdit, VisitFilter, VisitOperations } from "../../../ports/visit";
import { ScopedDataSource } from "../orm/runtime-sources";
import { withStaffContextRead } from "../staff-context/read";
import { withStaffContextWrite } from "../staff-context/write";
import { VisitRepository } from "./visit.repository";

export class ScopedVisits implements VisitOperations {
  constructor(
    private readonly context: StaffContextService,
    private readonly source: ScopedDataSource<"tenant">,
  ) {}
  list(s: AppointmentSelection, filter: VisitFilter) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      (manager) => new VisitRepository(manager, s.location).list(filter),
    );
  }
  detail(s: AppointmentSelection, id: string) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      (manager) => new VisitRepository(manager, s.location).detail(id),
    );
  }
  update(
    s: AppointmentSelection,
    id: string,
    version: string,
    input: VisitEdit,
  ) {
    return withStaffContextWrite(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      "visit.update_open",
      (manager) =>
        new VisitRepository(manager, s.location).update(id, version, input),
    );
  }
}
