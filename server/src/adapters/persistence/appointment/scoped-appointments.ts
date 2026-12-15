import { StaffContextService } from "../../../application/staff-context/service";
import { AppointmentInput } from "../../../domain/appointment/appointment";
import {
  AppointmentFilter,
  AppointmentOperations,
  AppointmentSelection,
} from "../../../ports/appointment";
import { ScopedDataSource } from "../orm/runtime-sources";
import { withStaffContextRead } from "../staff-context/read";
import { withStaffContextWrite } from "../staff-context/write";
import { AppointmentRepository } from "./appointment.repository";

export class ScopedAppointments implements AppointmentOperations {
  constructor(
    private readonly context: StaffContextService,
    private readonly source: ScopedDataSource<"tenant">,
  ) {}
  private read<T>(
    s: AppointmentSelection,
    work: (repo: AppointmentRepository) => Promise<T>,
  ) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      (manager) => work(new AppointmentRepository(manager, s.location)),
    );
  }
  private write<T>(
    s: AppointmentSelection,
    action: string,
    work: (
      repo: AppointmentRepository,
      verifySession: () => Promise<void>,
    ) => Promise<T>,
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
        work(new AppointmentRepository(manager, s.location), verifySession),
    );
  }
  list(s: AppointmentSelection, filter: AppointmentFilter) {
    return this.read(s, (repo) => repo.list(filter));
  }
  detail(s: AppointmentSelection, id: string) {
    return this.read(s, (repo) => repo.detail(id));
  }
  delete(s: AppointmentSelection, id: string, version: string) {
    return this.write(s, "appointment.delete", (repo, verifySession) =>
      repo.delete(id, version, verifySession),
    );
  }
  listDeleted(s: AppointmentSelection, limit: number, offset: number) {
    return this.read(s, (repo) => repo.listDeleted(limit, offset));
  }
  deletedDetail(s: AppointmentSelection, id: string) {
    return this.read(s, (repo) => repo.deletedDetail(id));
  }
  restore(s: AppointmentSelection, id: string, version: string) {
    return this.write(s, "appointment.restore", (repo, verifySession) =>
      repo.restore(id, version, verifySession),
    );
  }
  create(s: AppointmentSelection, input: AppointmentInput) {
    return this.write(s, "appointment.create", (repo) => repo.create(input));
  }
  update(
    s: AppointmentSelection,
    id: string,
    version: string,
    input: AppointmentInput,
  ) {
    return this.write(s, "appointment.update", (repo) =>
      repo.update(id, version, input),
    );
  }
  cancel(s: AppointmentSelection, id: string, version: string) {
    return this.write(s, "appointment.cancel", (repo) =>
      repo.cancel(id, version),
    );
  }
}
