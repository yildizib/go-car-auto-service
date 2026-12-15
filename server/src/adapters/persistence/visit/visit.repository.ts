import { EntityManager } from "typeorm";
import { PermissionKey } from "../../../domain/permissions/catalog";
import {
  VisitFailure,
  VisitInvalid,
  normalizeVisitEdit,
} from "../../../application/visit/service";
import {
  VisitClose,
  VisitEdit,
  VisitFilter,
  VisitLifecycle,
  VisitTransfer,
} from "../../../ports/visit";
import { HistorySubject, HistoryVisit } from "../../../ports/service-history";
import { CustomerEntity } from "../orm/customer.entity";
import { LocationEntity } from "../orm/location.entity";
import { ServiceVisitEntity } from "../orm/service-visit.entity";
import { VehicleEntity } from "../orm/vehicle.entity";
import { VisitHandoverEntity } from "../orm/visit-handover.entity";
import {
  OperationChecklistItemEntity,
  ServiceOperationEntity,
} from "../orm/work-media.entity";
import { getVerifiedRepository } from "../orm/tenant-scope";
import {
  lockTenantAdministration,
  permissionAllowed,
  permissionWriteContext,
  setVisitTransferDestination,
} from "../permissions/orm-permission-security";

const utc = (column: string) =>
  `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export class VisitRepository {
  constructor(
    private readonly manager: EntityManager,
    private readonly location: string,
  ) {}

  private projection() {
    return getVerifiedRepository(this.manager, ServiceVisitEntity)
      .createQueryBuilder("v")
      .select("v.id", "id")
      .addSelect("v.version", "version")
      .addSelect("v.locationId", "locationId")
      .addSelect("v.customerId", "customerId")
      .addSelect("v.vehicleId", "vehicleId")
      .addSelect("v.customerNameSnapshot", "customerName")
      .addSelect("v.plateSnapshot", "plate")
      .addSelect("v.status", "status")
      .addSelect(utc("v.createdAt"), "createdAt")
      .addSelect(utc("v.closedAt"), "closedAt");
  }

  private async readPermission() {
    if (!(await permissionAllowed(this.manager, "visit.read")))
      throw new VisitFailure("forbidden");
  }

  async historyPermission() {
    if (!(await permissionAllowed(this.manager, "history.read")))
      throw new VisitFailure("forbidden");
  }

  private filteredList(filter: VisitFilter) {
    const query = this.projection();
    if (filter.locationId)
      query.andWhere("v.locationId = :locationId", {
        locationId: filter.locationId,
      });
    if (filter.status)
      query.andWhere("v.status = :status", { status: filter.status });
    if (filter.from)
      query.andWhere("v.createdAt >= CAST(:from AS timestamptz)", {
        from: filter.from,
      });
    if (filter.to)
      query.andWhere("v.createdAt < CAST(:to AS timestamptz)", {
        to: filter.to,
      });
    return query
      .orderBy("v.createdAt", "DESC")
      .addOrderBy("v.id", "DESC")
      .limit(filter.limit)
      .offset(filter.offset);
  }

  async list(filter: VisitFilter) {
    await this.readPermission();
    return this.filteredList(filter).getRawMany();
  }

  async history(subject: HistorySubject, filter: VisitFilter) {
    await this.readPermission();
    const key = subject.kind === "customer" ? "v.customerId" : "v.vehicleId";
    return this.filteredList(filter)
      .innerJoin(
        LocationEntity,
        "location",
        "location.id = v.locationId AND location.tenantId = v.tenantId",
      )
      .addSelect("location.name", "locationName")
      .innerJoin(
        CustomerEntity,
        "customer",
        "customer.id = v.customerId AND customer.tenantId = v.tenantId",
      )
      .addSelect("customer.deletedAt IS NOT NULL", "customerDeleted")
      .innerJoin(
        VehicleEntity,
        "vehicle",
        "vehicle.id = v.vehicleId AND vehicle.tenantId = v.tenantId",
      )
      .addSelect("vehicle.deletedAt IS NOT NULL", "vehicleDeleted")
      .andWhere(`${key} = :subjectId`, { subjectId: subject.id })
      .getRawMany<HistoryVisit>();
  }

  private async get(id: string) {
    const rows = await this.projection()
      .innerJoin(
        LocationEntity,
        "location",
        "location.id = v.locationId AND location.tenantId = v.tenantId",
      )
      .addSelect("location.name", "locationName")
      .addSelect("v.appointmentId", "appointmentId")
      .addSelect("v.previousVisitId", "previousVisitId")
      .addSelect(
        (query) =>
          query
            .select("array_agg(child.id::text ORDER BY child.id)")
            .from(ServiceVisitEntity, "child")
            .where("v.status = 'closed'")
            .andWhere("child.tenantId = v.tenantId")
            .andWhere("child.vehicleId = v.vehicleId")
            .andWhere("child.previousVisitId = v.id"),
        "nextVisitIds",
      )
      .addSelect("v.odometerKm", "odometerKm")
      .addSelect("v.odometerUnavailableReason", "odometerUnavailableReason")
      .addSelect("v.complaint", "complaint")
      .addSelect("v.resultSummary", "resultSummary")
      .addSelect("v.pendingItemsReason", "pendingItemsReason")
      .addSelect("v.cancellationReason", "cancellationReason")
      .addSelect("v.transferReason", "transferReason")
      .addSelect(utc("v.updatedAt"), "updatedAt")
      .leftJoin(VisitHandoverEntity, "h", "h.visitId = v.id")
      .addSelect("h.kind", "handoverKind")
      .addSelect("h.personName", "handoverName")
      .addSelect("h.personPhone", "handoverPhone")
      .addSelect(utc("h.createdAt"), "handoverCreatedAt")
      .where("v.id = :id", { id })
      .orderBy("h.createdAt", "ASC")
      .addOrderBy("h.id", "ASC")
      .getRawMany<Record<string, unknown>>();
    if (rows.length === 0) throw new VisitFailure("not_found");
    const visit = { ...rows[0] };
    delete visit.handoverKind;
    delete visit.handoverName;
    delete visit.handoverPhone;
    delete visit.handoverCreatedAt;
    const handovers = rows
      .filter((row) => row.handoverKind !== null)
      .map((row) => ({
        kind: row.handoverKind,
        personName: row.handoverName,
        personPhone: row.handoverPhone,
        createdAt: row.handoverCreatedAt,
      }));
    return { ...visit, nextVisitIds: visit.nextVisitIds ?? [], handovers };
  }

  async detail(id: string) {
    await this.readPermission();
    return this.get(id);
  }

  private async requireLocationPermission(permission: PermissionKey) {
    await this.readPermission();
    if (!(await permissionAllowed(this.manager, permission, this.location)))
      throw new VisitFailure("forbidden");
  }

  private requireCurrentVisit(
    record: ServiceVisitEntity,
    version: string,
    status: "open" | "closed",
  ) {
    if (record.locationId !== this.location)
      throw new VisitFailure("forbidden");
    if (record.version !== version || record.status !== status)
      throw new VisitFailure("conflict");
  }

  private async writableVisit(
    id: string,
    version: string,
    permission:
      | "visit.update_open"
      | "visit.close"
      | "visit.cancel"
      | "visit.amend_closed",
  ) {
    const context = await permissionWriteContext(this.manager);
    await lockTenantAdministration(this.manager, context.tenant);
    await this.requireLocationPermission(permission);
    const visits = getVerifiedRepository(this.manager, ServiceVisitEntity);
    const visible = await visits.findOneBy({ id });
    if (!visible) throw new VisitFailure("not_found");
    if (visible.locationId !== this.location)
      throw new VisitFailure("forbidden");
    // Follow the vehicle-before-visit lock order used by vehicle edits.
    const vehicle = await getVerifiedRepository(
      this.manager,
      VehicleEntity,
    ).findOne({
      where: { id: visible.vehicleId },
      lock: { mode: "pessimistic_write" },
    });
    if (!vehicle) throw new VisitFailure("not_found");
    const record = await visits.findOne({
      where: { id },
      lock: { mode: "pessimistic_write" },
    });
    if (!record) throw new VisitFailure("not_found");
    this.requireCurrentVisit(
      record,
      version,
      permission === "visit.amend_closed" ? "closed" : "open",
    );
    if (record.vehicleId !== vehicle.id) throw new VisitFailure("conflict");
    return { visits, record, context };
  }

  async update(id: string, version: string, input: VisitEdit) {
    const value = normalizeVisitEdit(input);
    const { visits, record, context } = await this.writableVisit(
      id,
      version,
      "visit.update_open",
    );
    await visits.update(
      { id },
      {
        ...value,
        version: (BigInt(record.version) + 1n).toString(),
        updatedAt: context.eventTime,
        updatedBy: context.actor,
      },
    );
    return this.get(id);
  }
  async amendClosed(
    id: string,
    version: string,
    resultSummary: string,
    verifySession: () => Promise<void>,
  ) {
    const { visits, record, context } = await this.writableVisit(
      id,
      version,
      "visit.amend_closed",
    );
    if (record.resultSummary === resultSummary) throw new VisitInvalid();
    await verifySession();
    await visits.update(
      { id },
      {
        resultSummary,
        version: (BigInt(record.version) + 1n).toString(),
        updatedAt: context.eventTime,
        updatedBy: context.actor,
      },
    );
    return this.get(id);
  }

  async previewAmendClosed(
    id: string,
    version: string,
    proposedResultSummary: string,
  ) {
    await this.requireLocationPermission("visit.amend_closed");
    const record = await getVerifiedRepository(
      this.manager,
      ServiceVisitEntity,
    ).findOne({
      where: { id },
      select: {
        id: true,
        locationId: true,
        version: true,
        status: true,
        resultSummary: true,
      },
    });
    if (!record) throw new VisitFailure("not_found");
    this.requireCurrentVisit(record, version, "closed");
    if (record.resultSummary === proposedResultSummary)
      throw new VisitInvalid();
    return {
      id: record.id,
      version: record.version,
      currentResultSummary: record.resultSummary,
      proposedResultSummary,
    };
  }

  async finalize(
    id: string,
    version: string,
    input: VisitLifecycle,
    identity: { userId: string; actorId: string },
    verifySession: () => Promise<void>,
  ) {
    const locked = await this.writableVisit(id, version, `visit.${input.kind}`);
    const { visits, record, context } = locked;
    await verifySession();
    if (context.actor !== identity.actorId) throw new VisitFailure("forbidden");
    if (input.kind === "cancel") {
      await visits.update(
        { id },
        {
          version: (BigInt(record.version) + 1n).toString(),
          updatedAt: context.eventTime,
          updatedBy: context.actor,
          status: "canceled",
          cancellationReason: input.reason,
        },
      );
    } else {
      await this.closeLockedVisit(
        locked,
        input,
        identity.userId,
        verifySession,
      );
    }
    return this.get(id);
  }

  private async closeLockedVisit(
    {
      visits,
      record,
      context,
    }: Awaited<ReturnType<VisitRepository["writableVisit"]>>,
    input: VisitClose,
    staffUserId: string,
    verifySession: () => Promise<void>,
  ) {
    const id = record.id;
    const pending = await getVerifiedRepository(
      this.manager,
      OperationChecklistItemEntity,
    )
      .createQueryBuilder("item")
      .innerJoin(
        ServiceOperationEntity,
        "operation",
        "operation.tenantId = item.tenantId AND operation.id = item.operationId",
      )
      .where(
        "operation.tenantId = :tenant AND operation.visitId = :id AND operation.deletedAt IS NULL",
        { tenant: context.tenant, id },
      )
      .andWhere("item.status = :status", { status: "pending" })
      .getExists();
    if (pending && !input.pendingItemsReason) throw new VisitInvalid();
    await verifySession();
    const handovers = getVerifiedRepository(this.manager, VisitHandoverEntity);
    await handovers.save(
      handovers.create({
        tenantId: context.tenant,
        visitId: id,
        kind: "pickup",
        personName: input.pickupName,
        staffUserId,
        createdAt: context.eventTime,
        createdBy: context.actor,
      }),
    );
    await visits.update(
      { id },
      {
        version: (BigInt(record.version) + 1n).toString(),
        updatedAt: context.eventTime,
        updatedBy: context.actor,
        status: "closed",
        closedAt: context.eventTime,
        resultSummary: input.resultSummary,
        pendingItemsReason: input.pendingItemsReason ?? null,
      },
    );
  }

  async transfer(
    id: string,
    version: string,
    input: VisitTransfer,
    identity: { userId: string; actorId: string },
    verifySession: () => Promise<void>,
  ) {
    const locked = await this.writableVisit(id, version, "visit.close");
    const { visits, record, context } = locked;
    if (
      context.actor !== identity.actorId ||
      !(await permissionAllowed(
        this.manager,
        "visit.create",
        input.destinationLocationId,
      ))
    )
      throw new VisitFailure("forbidden");

    await this.closeLockedVisit(locked, input, identity.userId, verifySession);

    // RLS checks each write against its own location. Only change the
    // transaction-local location, leaving tenant, actor and request intact.
    await setVisitTransferDestination(
      this.manager,
      input.destinationLocationId,
    );
    await verifySession();
    const destination = await visits.save(
      visits.create({
        tenantId: context.tenant,
        locationId: input.destinationLocationId,
        customerId: record.customerId,
        vehicleId: record.vehicleId,
        previousVisitId: record.id,
        transferReason: input.reason,
        customerNameSnapshot: record.customerNameSnapshot,
        plateSnapshot: record.plateSnapshot,
        complaint: input.intake.complaint,
        odometerKm: input.intake.odometerKm ?? null,
        odometerUnavailableReason:
          input.intake.odometerUnavailableReason ?? null,
        status: "open",
        createdAt: context.eventTime,
        createdBy: context.actor,
      }),
    );
    const handovers = getVerifiedRepository(this.manager, VisitHandoverEntity);
    await handovers.save(
      handovers.create({
        tenantId: context.tenant,
        visitId: destination.id,
        kind: "dropoff",
        personName: input.intake.dropOffName,
        personPhone: input.intake.dropOffPhone,
        staffUserId: identity.userId,
        createdAt: context.eventTime,
        createdBy: context.actor,
      }),
    );
    return {
      source: await this.get(id),
      destination: await this.get(destination.id),
    };
  }
}
