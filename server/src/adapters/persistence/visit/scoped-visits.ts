import { StaffContextService } from "../../../application/staff-context/service";
import { VisitFailure } from "../../../application/visit/service";
import { StaffAuthService } from "../../../application/staff-auth/service";
import { AppointmentSelection } from "../../../ports/appointment";
import {
  VisitAmendment,
  VisitEdit,
  VisitFilter,
  VisitLifecycle,
  VisitOperations,
  VisitTransfer,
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
    return this.writeLifecycle(
      s,
      `visit.${input.kind}`,
      (repo, verifySession) =>
        repo.finalize(id, version, input, identity, verifySession),
    );
  }
  async transfer(
    s: AppointmentSelection,
    id: string,
    version: string,
    input: VisitTransfer,
  ) {
    const identity = await this.auth.currentIdentity(s.token, true);
    return this.writeLifecycle(
      s,
      "visit.transfer",
      (repo, verifySession) =>
        repo.transfer(id, version, input, identity, verifySession),
      input.reason,
    );
  }
  amendClosed(
    s: AppointmentSelection,
    id: string,
    version: string,
    input: VisitAmendment,
  ) {
    return this.writeLifecycle(
      s,
      "visit.amend_closed",
      (repo, verifySession) =>
        repo.amendClosed(id, version, input.resultSummary, verifySession),
      input.reason,
    );
  }
  previewAmendClosed(
    s: AppointmentSelection,
    id: string,
    version: string,
    resultSummary: string,
  ) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      (manager) =>
        new VisitRepository(manager, s.location).previewAmendClosed(
          id,
          version,
          resultSummary,
        ),
    );
  }

  private async writeLifecycle<T>(
    s: AppointmentSelection,
    action: string,
    work: (
      repository: VisitRepository,
      verifySession: () => Promise<void>,
    ) => Promise<T>,
    reason?: string,
  ) {
    try {
      return await withStaffContextWrite(
        this.context,
        this.source,
        s.token,
        s.tenant,
        s.location,
        s.request,
        action,
        (manager, verifySession) =>
          work(new VisitRepository(manager, s.location), verifySession),
        reason,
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
