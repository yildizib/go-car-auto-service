import { StaffContextService } from "../../../application/staff-context/service";
import { VisitFailure } from "../../../application/visit/service";
import { StaffAuthService } from "../../../application/staff-auth/service";
import { AppointmentSelection } from "../../../ports/appointment";
import {
  VisitEdit,
  VisitFilter,
  VisitLifecycle,
  VisitOperations,
} from "../../../ports/visit";
import { ScopedDataSource } from "../orm/runtime-sources";
import { withStaffContextRead } from "../staff-context/read";
import { withStaffContextWrite } from "../staff-context/write";
import { VisitRepository } from "./visit.repository";

export class ScopedVisits implements VisitOperations {
  constructor(
    private readonly context: StaffContextService,
    private readonly source: ScopedDataSource<"tenant">,
    private readonly auth: StaffAuthService,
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

  async finalize(
    s: AppointmentSelection,
    id: string,
    version: string,
    input: VisitLifecycle,
  ) {
    const identity = await this.auth.currentIdentity(s.token, true);
    try {
      return await withStaffContextWrite(
        this.context,
        this.source,
        s.token,
        s.tenant,
        s.location,
        s.request,
        `visit.${input.kind}`,
        (manager, verifySession) =>
          new VisitRepository(manager, s.location).finalize(
            id,
            version,
            input,
            identity,
            verifySession,
          ),
      );
    } catch (error) {
      const failure = error as { code?: string; message?: string };
      if (
        failure?.code === "P0001" &&
        failure.message === "staff session or selection unavailable"
      ) {
        await this.context.resolve(s.token, s.tenant, s.location);
        throw new VisitFailure("forbidden");
      }
      throw error;
    }
  }
}
