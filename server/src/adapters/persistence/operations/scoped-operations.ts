import { StaffContextService } from "../../../application/staff-context/service";
import { AppointmentSelection } from "../../../ports/appointment";
import {
  ChecklistEdit,
  FreeOperationEdit,
  OperationEdit,
  OperationPartChange,
  OperationPort,
} from "../../../ports/operations";
import { ScopedDataSource } from "../orm/runtime-sources";
import { withStaffContextRead } from "../staff-context/read";
import { withStaffContextWrite } from "../staff-context/write";
import { OperationRepository } from "./operation.repository";
import { EntityManager } from "typeorm";
import { tokenHash } from "../../../domain/staff-auth/password";
import { assertStaffSession } from "../orm/tenant-scope";

export class ScopedOperations implements OperationPort {
  constructor(
    private readonly context: StaffContextService,
    private readonly source: ScopedDataSource<"tenant">,
  ) {}
  private read<T>(
    s: AppointmentSelection,
    work: (repo: OperationRepository) => Promise<T>,
  ) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      (manager) => work(new OperationRepository(manager, s.tenant, s.location)),
    );
  }
  private async write<T>(
    s: AppointmentSelection,
    action: string,
    work: (manager: EntityManager) => Promise<T>,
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
        work,
      );
    } catch (error) {
      const failure = error as { code?: string; message?: string };
      if (
        failure?.code === "P0001" &&
        failure.message === "staff session or selection unavailable"
      ) {
        // Re-resolve outside the rolled-back transaction to retain the existing
        // distinction between an invalid session and an unavailable selection.
        await this.context.resolve(s.token, s.tenant, s.location);
      }
      throw error;
    }
  }
  list(s: AppointmentSelection, visitId: string) {
    return this.read(s, (repo) => repo.list(visitId));
  }
  detail(s: AppointmentSelection, visitId: string, operationId: string) {
    return this.read(s, (repo) => repo.detail(visitId, operationId));
  }
  voidOperation(
    s: AppointmentSelection,
    visitId: string,
    operationId: string,
    version: string,
  ) {
    return this.write(s, "operation.void_open", (m) =>
      new OperationRepository(m, s.tenant, s.location, () =>
        assertStaffSession(m, tokenHash(s.token)!),
      ).voidOperation(visitId, operationId, version),
    );
  }
  listVoidedOperations(s: AppointmentSelection, limit: number, offset: number) {
    return this.read(s, (repo) => repo.listVoidedOperations(limit, offset));
  }
  voidedOperation(s: AppointmentSelection, id: string) {
    return this.read(s, (repo) => repo.voidedOperation(id));
  }
  restoreOperation(s: AppointmentSelection, id: string, version: string) {
    return this.write(s, "operation.restore", (m) =>
      new OperationRepository(m, s.tenant, s.location, () =>
        assertStaffSession(m, tokenHash(s.token)!),
      ).restoreOperation(id, version),
    );
  }
  listVoidedParts(s: AppointmentSelection, limit: number, offset: number) {
    return this.read(s, (repo) => repo.listVoidedParts(limit, offset));
  }
  voidedPart(s: AppointmentSelection, id: string) {
    return this.read(s, (repo) => repo.voidedPart(id));
  }
  restorePart(s: AppointmentSelection, id: string, version: string) {
    return this.write(s, "operation.part.restore", (manager) =>
      new OperationRepository(manager, s.tenant, s.location, () =>
        assertStaffSession(manager, tokenHash(s.token)!),
      ).restorePart(id, version),
    );
  }
  listParts(
    s: AppointmentSelection,
    visitId: string,
    operationId: string,
    limit: number,
    offset: number,
  ) {
    return this.read(s, (repo) =>
      repo.listParts(visitId, operationId, limit, offset),
    );
  }
  changePart(
    s: AppointmentSelection,
    visitId: string,
    operationId: string,
    change: OperationPartChange,
  ) {
    return this.write(s, `operation.part.${change.kind}`, (manager) =>
      new OperationRepository(manager, s.tenant, s.location, () =>
        assertStaffSession(manager, tokenHash(s.token)!),
      ).changePart(visitId, operationId, change),
    );
  }
  create(
    s: AppointmentSelection,
    visitId: string,
    revisionId: string,
    input: OperationEdit,
  ) {
    return this.write(s, "operation.create", (m) =>
      new OperationRepository(m, s.tenant, s.location, () =>
        assertStaffSession(m, tokenHash(s.token)!),
      ).create(visitId, revisionId, input),
    );
  }
  createFree(
    s: AppointmentSelection,
    visitId: string,
    input: FreeOperationEdit,
  ) {
    return this.write(s, "operation.create", (m) =>
      new OperationRepository(m, s.tenant, s.location, () =>
        assertStaffSession(m, tokenHash(s.token)!),
      ).createFree(visitId, input),
    );
  }
  update(
    s: AppointmentSelection,
    visitId: string,
    operationId: string,
    version: string,
    input: OperationEdit,
  ) {
    return this.write(s, "operation.update_open", (m) =>
      new OperationRepository(m, s.tenant, s.location, () =>
        assertStaffSession(m, tokenHash(s.token)!),
      ).update(visitId, operationId, version, input),
    );
  }
  updateItem(
    s: AppointmentSelection,
    visitId: string,
    operationId: string,
    operationVersion: string,
    itemId: string,
    itemVersion: string,
    input: ChecklistEdit,
  ) {
    return this.write(s, "checklist.update", (m) =>
      new OperationRepository(m, s.tenant, s.location, () =>
        assertStaffSession(m, tokenHash(s.token)!),
      ).updateItem(
        visitId,
        operationId,
        operationVersion,
        itemId,
        itemVersion,
        input,
      ),
    );
  }
}
