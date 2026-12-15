import { QueryFailedError } from "typeorm";
import { VehicleFailure } from "../../../application/vehicle/service";
import { StaffContextService } from "../../../application/staff-context/service";
import { VehicleInput } from "../../../domain/vehicle/vehicle";
import { VehicleSelection, VehiclesPort } from "../../../ports/vehicle";
import { ScopedDataSource } from "../orm/runtime-sources";
import { withStaffContextRead } from "../staff-context/read";
import { withStaffContextWrite } from "../staff-context/write";
import { VehicleRepository } from "./vehicle.repository";

export class ScopedVehicles implements VehiclesPort {
  constructor(
    private readonly context: StaffContextService,
    private readonly source: ScopedDataSource<"tenant">,
  ) {}
  private read<T>(
    s: VehicleSelection,
    work: (repo: VehicleRepository) => Promise<T>,
  ) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      (manager) => work(new VehicleRepository(manager, s.location)),
    );
  }
  private async write<T>(
    s: VehicleSelection,
    action: string,
    work: (
      repo: VehicleRepository,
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
          work(new VehicleRepository(manager, s.location), verifySession),
        reason,
      );
    } catch (error) {
      const failure = error as { code?: string; message?: string };
      if (
        [
          "vehicle.amend_delivered",
          "vehicle.delete",
          "vehicle.restore",
        ].includes(action) &&
        failure?.code === "P0001" &&
        failure.message === "staff session or selection unavailable"
      ) {
        await this.context.resolve(s.token, s.tenant, s.location);
        throw new VehicleFailure("forbidden", "Selection unavailable");
      }
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string; constraint?: string }).code ===
          "23505" &&
        (error.driverError as { constraint?: string }).constraint ===
          "vehicle_active_vin"
      )
        throw new VehicleFailure("conflict", "VIN already in use");
      throw error;
    }
  }
  list(s: VehicleSelection, search: string, limit: number, offset: number) {
    return this.read(s, (repo) => repo.list(search, limit, offset));
  }
  detail(s: VehicleSelection, id: string) {
    return this.read(s, (repo) => repo.detail(id));
  }
  delete(s: VehicleSelection, id: string, version: string) {
    return this.write(s, "vehicle.delete", (repo, verifySession) =>
      repo.delete(id, version, verifySession),
    );
  }
  listDeleted(s: VehicleSelection, limit: number, offset: number) {
    return this.read(s, (repo) => repo.listDeleted(limit, offset));
  }
  deletedDetail(s: VehicleSelection, id: string) {
    return this.read(s, (repo) => repo.deletedDetail(id));
  }
  restore(s: VehicleSelection, id: string, version: string) {
    return this.write(s, "vehicle.restore", (repo, verifySession) =>
      repo.restore(id, version, verifySession),
    );
  }
  create(s: VehicleSelection, input: VehicleInput, customerId: string) {
    return this.write(s, "vehicle.create", (repo) =>
      repo.create(input, customerId),
    );
  }
  update(
    s: VehicleSelection,
    id: string,
    version: string,
    input: VehicleInput,
  ) {
    return this.write(s, "vehicle.update", (repo) =>
      repo.update(id, version, input),
    );
  }
  previewAmendDelivered(
    s: VehicleSelection,
    id: string,
    version: string,
    input: Required<VehicleInput>,
  ) {
    return this.read(s, (repo) =>
      repo.previewAmendDelivered(id, version, input),
    );
  }
  amendDelivered(
    s: VehicleSelection,
    id: string,
    version: string,
    input: Required<VehicleInput>,
    reason: string,
  ) {
    return this.write(
      s,
      "vehicle.amend_delivered",
      (repo, verifySession) =>
        repo.amendDelivered(id, version, input, verifySession),
      reason,
    );
  }
  associate(
    s: VehicleSelection,
    id: string,
    version: string,
    customerId: string,
  ) {
    return this.write(s, "vehicle.associate", (repo) =>
      repo.associate(id, version, customerId),
    );
  }
}
