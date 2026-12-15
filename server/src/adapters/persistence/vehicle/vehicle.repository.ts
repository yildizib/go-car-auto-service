import { EntityManager, IsNull } from "typeorm";
import { VehicleFailure } from "../../../application/vehicle/service";
import {
  VehicleInput,
  VehicleValidationError,
  normalizeVehicle,
} from "../../../domain/vehicle/vehicle";
import { CustomerEntity } from "../orm/customer.entity";
import { AppointmentEntity } from "../orm/appointment.entity";
import { ServiceVisitEntity } from "../orm/service-visit.entity";
import { VehicleEntity } from "../orm/vehicle.entity";
import { VehicleCustomerEntity } from "../orm/vehicle-customer.entity";
import { VisitHandoverEntity } from "../orm/visit-handover.entity";
import { getVerifiedRepository } from "../orm/tenant-scope";
import {
  lockTenantAdministration,
  permissionAllowed,
  permissionWriteContext,
} from "../permissions/orm-permission-security";

type VehicleWritePermission =
  | "vehicle.create"
  | "vehicle.update_open"
  | "vehicle.amend_delivered"
  | "vehicle.delete";

export class VehicleRepository {
  constructor(
    private readonly manager: EntityManager,
    private readonly location: string,
  ) {}
  private vehicles() {
    return getVerifiedRepository(this.manager, VehicleEntity);
  }
  private links() {
    return getVerifiedRepository(this.manager, VehicleCustomerEntity);
  }
  private async readPermission() {
    if (!(await permissionAllowed(this.manager, "vehicle.read")))
      throw new VehicleFailure("forbidden", "Permission denied");
  }
  private async writePermission(key: VehicleWritePermission) {
    const context = await permissionWriteContext(this.manager);
    await lockTenantAdministration(this.manager, context.tenant);
    if (key === "vehicle.amend_delivered" || key === "vehicle.delete")
      await this.readPermission();
    await this.locationPermission(key);
    return context;
  }
  private async locationPermission(
    key: VehicleWritePermission | "trash.read" | "trash.restore",
  ) {
    if (!(await permissionAllowed(this.manager, key, this.location)))
      throw new VehicleFailure("forbidden", "Permission denied");
  }
  private async customer(id: string) {
    const customer = await getVerifiedRepository(
      this.manager,
      CustomerEntity,
    ).findOneBy({ id, deletedAt: IsNull() });
    if (!customer) throw new VehicleFailure("not_found", "Customer not found");
  }
  private async locked(id: string, version: string, delivered = false) {
    // GE-206/209 delivery must lock this vehicle row first, before locking the
    // visit or inserting pickup, and hold that lock through commit. After any
    // lock wait it must recheck visit state and vehicle/customer invariants.
    // Otherwise a concurrent pickup can commit after our delivered check.
    const vehicle = await this.vehicles().findOne({
      where: { id, deletedAt: IsNull() },
      lock: { mode: "pessimistic_write" },
    });
    return this.requireVersionAndDelivery(vehicle, version, delivered);
  }
  private async requireVersionAndDelivery(
    vehicle: VehicleEntity | null,
    version: string,
    delivered: boolean,
  ) {
    if (!vehicle) throw new VehicleFailure("not_found", "Vehicle not found");
    if (vehicle.version !== version)
      throw new VehicleFailure("conflict", "Version conflict");
    if ((await this.isDelivered(vehicle.id)) !== delivered)
      throw new VehicleFailure(
        "conflict",
        delivered
          ? "Vehicle has not been delivered"
          : "Delivered vehicle requires amendment",
      );
    return vehicle;
  }
  private isDelivered(id: string) {
    return getVerifiedRepository(this.manager, ServiceVisitEntity)
      .createQueryBuilder("visit")
      .innerJoin(
        VisitHandoverEntity,
        "handover",
        "handover.tenantId = visit.tenantId AND handover.visitId = visit.id AND handover.kind = :kind",
        { kind: "pickup" },
      )
      .where("visit.vehicleId = :id", { id })
      .getExists();
  }
  async list(search: string, limit: number, offset: number) {
    await this.readPermission();
    const query = getVerifiedRepository(this.manager, VehicleEntity)
      .createQueryBuilder("vehicle")
      .where("vehicle.deletedAt IS NULL");
    if (search.trim()) {
      const escaped = search.trim().replace(/[\\%_]/g, "\\$&");
      const vin = search.replace(/\s/g, "").replace(/[\\%_]/g, "\\$&");
      query.andWhere(
        "(vehicle.plate ILIKE :search ESCAPE '\\' OR regexp_replace(vehicle.vin, '[[:space:]]', '', 'g') ILIKE :vin ESCAPE '\\')",
        { search: `%${escaped}%`, vin: `%${vin}%` },
      );
    }
    return (
      await query
        .orderBy("vehicle.id", "ASC")
        .take(limit)
        .skip(offset)
        .getMany()
    ).map(publicVehicle);
  }
  async detail(id: string) {
    await this.readPermission();
    const vehicle = await this.vehicles().findOneBy({
      id,
      deletedAt: IsNull(),
    });
    if (!vehicle) throw new VehicleFailure("not_found", "Vehicle not found");
    return {
      ...publicVehicle(vehicle),
      delivered: await this.isDelivered(id),
      associations: await this.associations(id),
    };
  }
  private async associations(id: string) {
    const links = await getVerifiedRepository(
      this.manager,
      VehicleCustomerEntity,
    )
      .createQueryBuilder("link")
      .where("link.vehicleId = :id", { id })
      .addSelect(
        `to_char(link.validFrom AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        "valid_from_utc",
      )
      .addSelect(
        `to_char(link.validTo AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        "valid_to_utc",
      )
      .orderBy("link.validFrom", "DESC")
      .addOrderBy("link.id", "DESC")
      .getRawAndEntities<{
        valid_from_utc: string;
        valid_to_utc: string | null;
      }>();
    return links.entities.map((link, index) => ({
      id: link.id,
      customerId: link.customerId,
      validFrom: links.raw[index].valid_from_utc,
      validTo: links.raw[index].valid_to_utc,
    }));
  }
  private async authorizeTrashRead() {
    await this.readPermission();
    await this.locationPermission("vehicle.delete");
    await this.locationPermission("trash.read");
  }
  private deletedVehicles() {
    return getVerifiedRepository(this.manager, VehicleEntity)
      .createQueryBuilder("vehicle")
      .addSelect(
        `to_char(vehicle.deleted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        "deletedAtUtc",
      )
      .where("vehicle.deletedAt IS NOT NULL");
  }
  async listDeleted(limit: number, offset: number) {
    await this.authorizeTrashRead();
    const { entities, raw } = await this.deletedVehicles()
      .orderBy("vehicle.deletedAt", "DESC")
      .addOrderBy("vehicle.id", "DESC")
      .take(limit)
      .skip(offset)
      .getRawAndEntities<{ deletedAtUtc: string }>();
    return entities.map((vehicle, index) => ({
      ...publicVehicle(vehicle),
      deletedAt: raw[index].deletedAtUtc,
      deletedBy: vehicle.deletedBy,
    }));
  }
  async deletedDetail(id: string) {
    await this.authorizeTrashRead();
    const {
      entities: [vehicle],
      raw: [metadata],
    } = await this.deletedVehicles()
      .andWhere("vehicle.id = :id", { id })
      .getRawAndEntities<{ deletedAtUtc: string }>();
    if (!vehicle) throw new VehicleFailure("not_found", "Vehicle not found");
    return {
      ...publicVehicle(vehicle),
      deletedAt: metadata.deletedAtUtc,
      deletedBy: vehicle.deletedBy,
      delivered: await this.isDelivered(id),
      associations: await this.associations(id),
    };
  }
  async delete(
    id: string,
    version: string,
    verifySession: () => Promise<void>,
  ) {
    const context = await this.writePermission("vehicle.delete");
    const vehicle = await this.locked(id, version);
    const reference = { tenantId: vehicle.tenantId, vehicleId: id };
    if (
      (await getVerifiedRepository(this.manager, AppointmentEntity).existsBy({
        ...reference,
        status: "scheduled",
        deletedAt: IsNull(),
      })) ||
      (await getVerifiedRepository(this.manager, ServiceVisitEntity).existsBy({
        ...reference,
        status: "open",
      }))
    )
      throw new VehicleFailure(
        "conflict",
        "Vehicle has active service references",
      );
    await verifySession();
    return this.saveDeletion(vehicle, context, true);
  }
  async restore(
    id: string,
    version: string,
    verifySession: () => Promise<void>,
  ) {
    const context = await this.writePermission("vehicle.delete");
    await this.locationPermission("trash.read");
    await this.locationPermission("trash.restore");
    const vehicle = await this.vehicles().findOne({
      where: { id },
      lock: { mode: "pessimistic_write" },
    });
    if (!vehicle) throw new VehicleFailure("not_found", "Vehicle not found");
    if (
      !vehicle.deletedAt ||
      vehicle.version !== version ||
      (await this.isDelivered(id))
    )
      throw new VehicleFailure(
        "conflict",
        "Vehicle is not eligible for restoration",
      );
    const current = await this.links().findOneBy({
      vehicleId: id,
      validTo: IsNull(),
    });
    const hasCustomer =
      current &&
      (await getVerifiedRepository(this.manager, CustomerEntity).existsBy({
        id: current.customerId,
        deletedAt: IsNull(),
      }));
    if ((vehicle.status === "active" || current) && !hasCustomer)
      throw new VehicleFailure(
        "conflict",
        "Vehicle requires a current customer",
      );
    await verifySession();
    // The existing partial unique index checks the normalized VIN when this row becomes visible again.
    return this.saveDeletion(vehicle, context, false);
  }
  private async saveDeletion(
    vehicle: VehicleEntity,
    context: Awaited<ReturnType<typeof permissionWriteContext>>,
    deleted: boolean,
  ) {
    vehicle.deletedAt = deleted ? context.eventTime : null;
    vehicle.deletedBy = deleted ? context.actor : null;
    vehicle.updatedAt = context.eventTime;
    vehicle.updatedBy = context.actor;
    vehicle.version = (BigInt(vehicle.version) + 1n).toString();
    await this.vehicles().save(vehicle);
    return { id: vehicle.id, version: vehicle.version };
  }
  async create(input: VehicleInput, customerId: string) {
    const value = normalizeVehicle(input);
    const context = await this.writePermission("vehicle.create");
    await this.customer(customerId);
    const repo = this.vehicles();
    const vehicle = await repo.save(
      repo.create({
        ...value,
        normalizedPlate: value.plate.toUpperCase(),
        tenantId: context.tenant,
        createdAt: context.eventTime,
        createdBy: context.actor,
      }),
    );
    const links = this.links();
    await links.save(
      links.create({
        tenantId: context.tenant,
        vehicleId: vehicle.id,
        customerId,
        validFrom: context.eventTime,
        createdAt: context.eventTime,
        createdBy: context.actor,
      }),
    );
    return publicVehicle(vehicle);
  }
  async update(id: string, version: string, input: VehicleInput) {
    const value = normalizeVehicle(input);
    const context = await this.writePermission("vehicle.update_open");
    const vehicle = await this.locked(id, version);
    return this.saveMaster(vehicle, value, context);
  }
  async previewAmendDelivered(
    id: string,
    version: string,
    proposedVehicle: Required<VehicleInput>,
  ) {
    await this.readPermission();
    await this.locationPermission("vehicle.amend_delivered");
    const vehicle = await this.requireVersionAndDelivery(
      await this.vehicles().findOneBy({ id, deletedAt: IsNull() }),
      version,
      true,
    );
    return {
      id: vehicle.id,
      version: vehicle.version,
      currentVehicle: requireChangedMaster(vehicle, proposedVehicle),
      proposedVehicle,
    };
  }
  async amendDelivered(
    id: string,
    version: string,
    value: Required<VehicleInput>,
    verifySession: () => Promise<void>,
  ) {
    const context = await this.writePermission("vehicle.amend_delivered");
    const vehicle = await this.locked(id, version, true);
    requireChangedMaster(vehicle, value);
    await verifySession();
    return this.saveMaster(vehicle, value, context);
  }
  private async saveMaster(
    vehicle: VehicleEntity,
    value: Required<VehicleInput>,
    context: { eventTime: Date; actor: string },
  ) {
    Object.assign(vehicle, value, {
      normalizedPlate: value.plate.toUpperCase(),
      version: (BigInt(vehicle.version) + 1n).toString(),
      updatedAt: context.eventTime,
      updatedBy: context.actor,
    });
    return publicVehicle(await this.vehicles().save(vehicle));
  }
  async associate(id: string, version: string, customerId: string) {
    const context = await this.writePermission("vehicle.update_open");
    const vehicle = await this.locked(id, version);
    await this.customer(customerId);
    const links = this.links();
    const current = await links.findOneBy({ vehicleId: id, validTo: IsNull() });
    if (current?.customerId === customerId)
      throw new VehicleFailure("conflict", "Customer already current");
    if (current) {
      if (context.eventTime.getTime() <= current.validFrom.getTime())
        throw new VehicleFailure(
          "conflict",
          "Association time must advance; retry",
        );
      current.validTo = context.eventTime;
      current.updatedAt = context.eventTime;
      current.updatedBy = context.actor;
      current.version = (BigInt(current.version) + 1n).toString();
      await links.save(current);
    }
    await links.save(
      links.create({
        tenantId: context.tenant,
        vehicleId: id,
        customerId,
        validFrom: context.eventTime,
        createdAt: context.eventTime,
        createdBy: context.actor,
      }),
    );
    vehicle.version = (BigInt(vehicle.version) + 1n).toString();
    vehicle.updatedAt = context.eventTime;
    vehicle.updatedBy = context.actor;
    return publicVehicle(await this.vehicles().save(vehicle));
  }
}

function publicVehicle(vehicle: VehicleEntity) {
  return {
    id: vehicle.id,
    ...vehicleMaster(vehicle),
    version: vehicle.version,
  };
}

function vehicleMaster(vehicle: VehicleEntity): Required<VehicleInput> {
  return {
    plate: vehicle.plate,
    plateCountry: vehicle.plateCountry,
    vin: vehicle.vin,
    make: vehicle.make,
    model: vehicle.model,
    status: vehicle.status,
  };
}

function requireChangedMaster(
  vehicle: VehicleEntity,
  proposed: Required<VehicleInput>,
) {
  const current = vehicleMaster(vehicle);
  if (
    Object.entries(current).every(
      ([key, value]) => proposed[key as keyof VehicleInput] === value,
    )
  )
    throw new VehicleValidationError();
  return current;
}
