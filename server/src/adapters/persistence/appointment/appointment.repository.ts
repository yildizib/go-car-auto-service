import { EntityManager, IsNull } from "typeorm";
import { AppointmentFailure } from "../../../application/appointment/service";
import {
  AppointmentInput,
  normalizeAppointment,
} from "../../../domain/appointment/appointment";
import { AppointmentFilter } from "../../../ports/appointment";
import { AppointmentEntity } from "../orm/appointment.entity";
import { CustomerEntity } from "../orm/customer.entity";
import { ServiceVisitEntity } from "../orm/service-visit.entity";
import { VehicleEntity } from "../orm/vehicle.entity";
import { getVerifiedRepository } from "../orm/tenant-scope";
import {
  lockTenantAdministration,
  permissionAllowed,
  permissionWriteContext,
} from "../permissions/orm-permission-security";

export class AppointmentRepository {
  constructor(
    private readonly manager: EntityManager,
    private readonly location: string,
  ) {}
  private appointments() {
    return getVerifiedRepository(this.manager, AppointmentEntity);
  }
  private async readPermission() {
    if (!(await permissionAllowed(this.manager, "appointment.read")))
      throw new AppointmentFailure("forbidden", "Permission denied");
  }
  private async writePermission(
    key:
      | "appointment.create"
      | "appointment.update"
      | "appointment.cancel"
      | "appointment.delete",
  ) {
    const context = await permissionWriteContext(this.manager);
    await lockTenantAdministration(this.manager, context.tenant);
    if (!(await permissionAllowed(this.manager, key, this.location)))
      throw new AppointmentFailure("forbidden", "Permission denied");
    return context;
  }
  private async references(
    value: Pick<AppointmentInput, "customerId" | "vehicleId">,
    unavailable: "not_found" | "conflict" = "not_found",
  ) {
    if (
      value.customerId &&
      !(await getVerifiedRepository(this.manager, CustomerEntity).findOneBy({
        id: value.customerId,
        deletedAt: IsNull(),
      }))
    )
      throw new AppointmentFailure(unavailable, "Customer not found");
    if (
      value.vehicleId &&
      !(await getVerifiedRepository(this.manager, VehicleEntity).findOneBy({
        id: value.vehicleId,
        deletedAt: IsNull(),
      }))
    )
      throw new AppointmentFailure(unavailable, "Vehicle not found");
  }
  private async lock(id: string, version: string) {
    const record = await this.appointments().findOne({
      where: { id, deletedAt: IsNull() },
      lock: { mode: "pessimistic_write" },
    });
    if (!record)
      throw new AppointmentFailure("not_found", "Appointment not found");
    if (record.locationId !== this.location)
      throw new AppointmentFailure("forbidden", "Location unavailable");
    if (record.version !== version || record.status !== "scheduled")
      throw new AppointmentFailure(
        "conflict",
        "Appointment changed or is no longer scheduled",
      );
    return record;
  }
  private projection() {
    return getVerifiedRepository(this.manager, AppointmentEntity)
      .createQueryBuilder("a")
      .select("a.id", "id")
      .addSelect("a.locationId", "locationId")
      .addSelect("a.customerId", "customerId")
      .addSelect("a.vehicleId", "vehicleId")
      .addSelect("a.contactName", "contactName")
      .addSelect("a.contactPhone", "contactPhone")
      .addSelect("a.plateHint", "plateHint")
      .addSelect("a.reason", "reason")
      .addSelect("a.status", "status")
      .addSelect("a.version", "version")
      .addSelect(
        `to_char(a.scheduledAt AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        "scheduledAt",
      )
      .addSelect(
        `to_char(a.createdAt AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        "createdAt",
      )
      .addSelect("a.createdBy", "createdBy")
      .addSelect(
        `to_char(a.updatedAt AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        "updatedAt",
      )
      .addSelect("a.updatedBy", "updatedBy");
  }
  private async get(id: string) {
    const record = await this.projection()
      .where("a.deletedAt IS NULL")
      .andWhere("a.id = :id", { id })
      .getRawOne();
    if (!record)
      throw new AppointmentFailure("not_found", "Appointment not found");
    return record as Record<string, unknown>;
  }
  async list(filter: AppointmentFilter) {
    await this.readPermission();
    const query = this.projection().where("a.deletedAt IS NULL");
    if (filter.locationId)
      query.andWhere("a.locationId = :locationId", {
        locationId: filter.locationId,
      });
    if (filter.from)
      query.andWhere("a.scheduledAt >= CAST(:from AS timestamptz)", {
        from: filter.from,
      });
    if (filter.to)
      query.andWhere("a.scheduledAt < CAST(:to AS timestamptz)", {
        to: filter.to,
      });
    return query
      .orderBy("a.scheduledAt", "ASC")
      .addOrderBy("a.id", "ASC")
      .limit(filter.limit)
      .offset(filter.offset)
      .getRawMany();
  }
  async detail(id: string) {
    await this.readPermission();
    return this.get(id);
  }
  private async requireTrashPermission(
    key: "appointment.delete" | "trash.read" | "trash.restore",
  ) {
    if (!(await permissionAllowed(this.manager, key, this.location)))
      throw new AppointmentFailure("forbidden", "Permission denied");
  }
  private async authorizeTrashRead() {
    await this.readPermission();
    await this.requireTrashPermission("appointment.delete");
    await this.requireTrashPermission("trash.read");
  }
  private deletedAppointments() {
    return this.projection()
      .addSelect(
        `to_char(a.deletedAt AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        "deletedAt",
      )
      .addSelect("a.deletedBy", "deletedBy")
      .where("a.deletedAt IS NOT NULL AND a.locationId = :location", {
        location: this.location,
      });
  }
  async listDeleted(limit: number, offset: number) {
    await this.authorizeTrashRead();
    return this.deletedAppointments()
      .orderBy("a.deletedAt", "DESC")
      .addOrderBy("a.id", "DESC")
      .limit(limit)
      .offset(offset)
      .getRawMany();
  }
  async deletedDetail(id: string) {
    await this.authorizeTrashRead();
    const record = await this.deletedAppointments()
      .andWhere("a.id = :id", { id })
      .getRawOne();
    if (!record)
      throw new AppointmentFailure("not_found", "Appointment not found");
    return record;
  }
  private async requireUnconverted(record: AppointmentEntity) {
    if (
      await getVerifiedRepository(this.manager, ServiceVisitEntity).existsBy({
        tenantId: record.tenantId,
        appointmentId: record.id,
      })
    )
      throw new AppointmentFailure(
        "conflict",
        "Appointment is already converted",
      );
  }
  async delete(
    id: string,
    version: string,
    verifySession: () => Promise<void>,
  ) {
    const context = await this.writePermission("appointment.delete");
    await this.readPermission();
    const record = await this.lock(id, version);
    await this.requireUnconverted(record);
    await verifySession();
    return this.saveDeletion(record, context, true);
  }
  async restore(
    id: string,
    version: string,
    verifySession: () => Promise<void>,
  ) {
    const context = await this.writePermission("appointment.delete");
    await this.readPermission();
    await this.requireTrashPermission("trash.read");
    await this.requireTrashPermission("trash.restore");
    const record = await this.appointments().findOne({
      where: { id, locationId: this.location },
      lock: { mode: "pessimistic_write" },
    });
    if (!record)
      throw new AppointmentFailure("not_found", "Appointment not found");
    if (
      !record.deletedAt ||
      record.status !== "scheduled" ||
      record.version !== version
    )
      throw new AppointmentFailure(
        "conflict",
        "Appointment state or version changed",
      );
    await this.requireUnconverted(record);
    await this.references(record, "conflict");
    await verifySession();
    return this.saveDeletion(record, context, false);
  }
  private async saveDeletion(
    record: AppointmentEntity,
    context: Awaited<ReturnType<typeof permissionWriteContext>>,
    deleted: boolean,
  ) {
    const version = (BigInt(record.version) + 1n).toString();
    await this.appointments().update(
      { id: record.id },
      {
        deletedAt: deleted ? context.eventTime : null,
        deletedBy: deleted ? context.actor : null,
        updatedAt: context.eventTime,
        updatedBy: context.actor,
        version,
      },
    );
    return { id: record.id, version };
  }
  async create(input: AppointmentInput) {
    const value = normalizeAppointment(input);
    const context = await this.writePermission("appointment.create");
    await this.references(value);
    const result = await getVerifiedRepository(this.manager, AppointmentEntity)
      .createQueryBuilder()
      .insert()
      .values({
        ...value,
        scheduledAt: () => "CAST(:scheduledAt AS timestamptz)",
        tenantId: context.tenant,
        locationId: this.location,
        status: "scheduled",
        createdAt: context.eventTime,
        createdBy: context.actor,
      })
      .setParameter("scheduledAt", value.scheduledAt)
      .returning(["id"])
      .execute();
    return this.get(result.identifiers[0].id as string);
  }
  async update(id: string, version: string, input: AppointmentInput) {
    const value = normalizeAppointment(input);
    const context = await this.writePermission("appointment.update");
    const record = await this.lock(id, version);
    await this.references(value);
    await getVerifiedRepository(this.manager, AppointmentEntity)
      .createQueryBuilder()
      .update()
      .set({
        ...value,
        scheduledAt: () => "CAST(:scheduledAt AS timestamptz)",
        version: (BigInt(record.version) + 1n).toString(),
        updatedAt: context.eventTime,
        updatedBy: context.actor,
      })
      .where("id = :id", { id })
      .setParameter("scheduledAt", value.scheduledAt)
      .execute();
    return this.get(id);
  }
  async cancel(id: string, version: string) {
    const context = await this.writePermission("appointment.cancel");
    const record = await this.lock(id, version);
    await getVerifiedRepository(this.manager, AppointmentEntity)
      .createQueryBuilder()
      .update()
      .set({
        status: "canceled",
        version: (BigInt(record.version) + 1n).toString(),
        updatedAt: context.eventTime,
        updatedBy: context.actor,
      })
      .where("id = :id", { id })
      .execute();
    return this.get(id);
  }
}
