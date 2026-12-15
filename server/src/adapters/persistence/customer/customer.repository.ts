import { CustomerFailure } from "../../../application/customer/service";
import { EntityManager, IsNull } from "typeorm";
import {
  ContactInput,
  CustomerInput,
  normalizeContact,
  normalizeCustomer,
} from "../../../domain/customer/customer";
import { CustomerEntity } from "../orm/customer.entity";
import { CustomerContactEntity } from "../orm/customer-contact.entity";
import { AppointmentEntity } from "../orm/appointment.entity";
import { ServiceVisitEntity } from "../orm/service-visit.entity";
import { VehicleCustomerEntity } from "../orm/vehicle-customer.entity";
import { VehicleEntity } from "../orm/vehicle.entity";
import { getVerifiedRepository } from "../orm/tenant-scope";
import {
  lockTenantAdministration,
  permissionAllowed,
  permissionWriteContext,
} from "../permissions/orm-permission-security";

export class CustomerRepository {
  constructor(
    private readonly manager: EntityManager,
    private readonly locationId: string,
    private readonly verifySession?: () => Promise<void>,
  ) {}

  private customers() {
    return getVerifiedRepository(this.manager, CustomerEntity);
  }
  private contacts() {
    return getVerifiedRepository(this.manager, CustomerContactEntity);
  }
  private async authorizeWrite(
    key: "customer.create" | "customer.update" | "customer.delete",
  ) {
    const context = await permissionWriteContext(this.manager);
    await lockTenantAdministration(this.manager, context.tenant);
    if (!(await permissionAllowed(this.manager, key, this.locationId)))
      throw new CustomerFailure("forbidden", "Permission denied");
    return context;
  }
  async authorizeRead() {
    if (!(await permissionAllowed(this.manager, "customer.read")))
      throw new CustomerFailure("forbidden", "Permission denied");
  }
  private async requireLocationPermission(
    key: "customer.delete" | "trash.read" | "trash.restore",
  ) {
    if (!(await permissionAllowed(this.manager, key, this.locationId)))
      throw new CustomerFailure("forbidden", "Permission denied");
  }
  private async authorizeTrashRead() {
    await this.authorizeRead();
    await this.requireLocationPermission("customer.delete");
    await this.requireLocationPermission("trash.read");
  }
  private deletedCustomers() {
    return getVerifiedRepository(this.manager, CustomerEntity)
      .createQueryBuilder("customer")
      .addSelect(
        `to_char(customer.deleted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        "deletedAtUtc",
      )
      .where("customer.deletedAt IS NOT NULL");
  }
  async listDeleted(limit: number, offset: number) {
    await this.authorizeTrashRead();
    const { entities, raw } = await this.deletedCustomers()
      .orderBy("customer.deletedAt", "DESC")
      .addOrderBy("customer.id", "DESC")
      .take(limit)
      .skip(offset)
      .getRawAndEntities<{ deletedAtUtc: string }>();
    return entities.map((customer, index) => ({
      ...publicCustomer(customer),
      deletedAt: raw[index].deletedAtUtc,
      deletedBy: customer.deletedBy,
    }));
  }
  async deletedDetail(id: string) {
    await this.authorizeTrashRead();
    const {
      entities: [customer],
      raw: [metadata],
    } = await this.deletedCustomers()
      .andWhere("customer.id = :id", { id })
      .getRawAndEntities<{ deletedAtUtc: string }>();
    if (!customer) throw new CustomerFailure("not_found", "Customer not found");
    return {
      ...publicCustomer(customer),
      deletedAt: metadata.deletedAtUtc,
      deletedBy: customer.deletedBy,
      contacts: await this.publicContacts(id),
    };
  }
  private async requireUnreferenced(customer: CustomerEntity) {
    const reference = { tenantId: customer.tenantId, customerId: customer.id };
    const currentVehicle = await getVerifiedRepository(
      this.manager,
      VehicleCustomerEntity,
    )
      .createQueryBuilder("association")
      .innerJoin(
        VehicleEntity,
        "vehicle",
        "vehicle.tenantId = association.tenantId AND vehicle.id = association.vehicleId",
      )
      .where(
        "association.tenantId = :tenantId AND association.customerId = :customerId",
        reference,
      )
      .andWhere("association.validTo IS NULL AND vehicle.deletedAt IS NULL")
      .getExists();
    if (
      currentVehicle ||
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
      throw new CustomerFailure(
        "conflict",
        "Customer has active service references",
      );
  }
  async delete(id: string, version: string) {
    const context = await this.authorizeWrite("customer.delete");
    await this.authorizeRead();
    const customer = await this.customers().findOne({
      where: { id, deletedAt: IsNull() },
      lock: { mode: "pessimistic_write" },
    });
    if (!customer) throw new CustomerFailure("not_found", "Customer not found");
    if (customer.version !== version)
      throw new CustomerFailure("conflict", "Version conflict");
    // Other customer-reference writers also hold the tenant administration lock.
    await this.requireUnreferenced(customer);
    return this.saveDeletion(customer, context, true);
  }
  async restore(id: string, version: string) {
    const context = await this.authorizeWrite("customer.delete");
    await this.authorizeRead();
    await this.requireLocationPermission("trash.read");
    await this.requireLocationPermission("trash.restore");
    const customer = await this.customers().findOne({
      where: { id },
      lock: { mode: "pessimistic_write" },
    });
    if (!customer) throw new CustomerFailure("not_found", "Customer not found");
    if (!customer.deletedAt || customer.version !== version)
      throw new CustomerFailure(
        "conflict",
        "Customer state or version changed",
      );
    if (customer.kind === "organization" && !(await this.hasPrimaryContact(id)))
      throw new CustomerFailure(
        "conflict",
        "Organization requires a primary contact",
      );
    return this.saveDeletion(customer, context, false);
  }
  private async saveDeletion(
    customer: CustomerEntity,
    context: Awaited<ReturnType<typeof permissionWriteContext>>,
    deleted: boolean,
  ) {
    if (!this.verifySession)
      throw new Error("Write session assertion required");
    await this.verifySession();
    customer.deletedAt = deleted ? context.eventTime : null;
    customer.deletedBy = deleted ? context.actor : null;
    customer.updatedAt = context.eventTime;
    customer.updatedBy = context.actor;
    customer.version = (BigInt(customer.version) + 1n).toString();
    await this.customers().save(customer);
    return { id: customer.id, version: customer.version };
  }
  private async hasPrimaryContact(id: string) {
    return this.contacts().findOneBy({
      customerId: id,
      isPrimary: true,
      deletedAt: IsNull(),
    });
  }
  async list(search: string, limit: number, offset: number) {
    await this.authorizeRead();
    const query = getVerifiedRepository(this.manager, CustomerEntity)
      .createQueryBuilder("customer")
      .where("customer.deletedAt IS NULL");
    if (search.trim()) {
      const escaped = search.trim().replace(/[\\%_]/g, "\\$&");
      query
        .leftJoin(
          CustomerContactEntity,
          "contact",
          "contact.customerId = customer.id AND contact.tenantId = customer.tenantId AND contact.deletedAt IS NULL",
        )
        .distinct(true)
        .andWhere(
          "(customer.firstName ILIKE :search ESCAPE '\\' OR customer.lastName ILIKE :search ESCAPE '\\' OR customer.organizationName ILIKE :search ESCAPE '\\' OR customer.phone ILIKE :search ESCAPE '\\' OR contact.fullName ILIKE :search ESCAPE '\\' OR contact.phone ILIKE :search ESCAPE '\\')",
          { search: `%${escaped}%` },
        );
    }
    const items = await query
      .orderBy("customer.id", "ASC")
      .take(limit)
      .skip(offset)
      .getMany();
    return items.map(publicCustomer);
  }
  async detail(id: string) {
    await this.authorizeRead();
    const customer = await this.customers().findOneBy({
      id,
      deletedAt: IsNull(),
    });
    if (!customer) throw new CustomerFailure("not_found", "Customer not found");
    return {
      ...publicCustomer(customer),
      contacts: await this.publicContacts(id),
    };
  }
  private async publicContacts(id: string) {
    const contacts = await this.contacts().find({
      where: { customerId: id, deletedAt: IsNull() },
      order: { id: "ASC" },
    });
    return contacts.map(publicContact);
  }
  async create(input: CustomerInput, primaryContact?: ContactInput) {
    const value = normalizeCustomer(input);
    const contact = primaryContact
      ? normalizeContact(primaryContact)
      : undefined;
    if (value.kind === "organization" && (!contact || !contact.isPrimary))
      throw new CustomerFailure(
        "conflict",
        "Organization requires a primary contact",
      );
    const context = await this.authorizeWrite("customer.create");
    const customer = await this.customers().save(
      this.customers().create({
        ...value,
        tenantId: context.tenant,
        createdBy: context.actor,
        createdAt: context.eventTime,
      }),
    );
    if (contact)
      await this.contacts().save(
        this.contacts().create({
          ...contact,
          customerId: customer.id,
          tenantId: context.tenant,
          createdBy: context.actor,
          createdAt: context.eventTime,
        }),
      );
    return publicCustomer(customer);
  }
  async update(id: string, version: string, input: CustomerInput) {
    const value = normalizeCustomer(input);
    const context = await this.authorizeWrite("customer.update");
    const customer = await this.customers().findOne({
      where: { id, deletedAt: IsNull() },
      lock: { mode: "pessimistic_write" },
    });
    if (!customer) throw new CustomerFailure("not_found", "Customer not found");
    if (customer.version !== version)
      throw new CustomerFailure("conflict", "Version conflict");
    if (input.nationalId === undefined) value.nationalId = customer.nationalId;
    if (input.taxId === undefined) value.taxId = customer.taxId;
    if (value.kind === "organization") {
      const primary = await this.hasPrimaryContact(id);
      if (!primary)
        throw new CustomerFailure(
          "conflict",
          "Organization requires a primary contact",
        );
    }
    Object.assign(customer, value, {
      version: (BigInt(customer.version) + 1n).toString(),
      updatedAt: context.eventTime,
      updatedBy: context.actor,
    });
    return publicCustomer(await this.customers().save(customer));
  }
  async saveContact(
    customerId: string,
    input: ContactInput,
    existing?: { id: string; version: string },
  ) {
    const value = normalizeContact(input);
    const context = await this.authorizeWrite("customer.update");
    const customer = await this.customers().findOne({
      where: { id: customerId, deletedAt: IsNull() },
      lock: { mode: "pessimistic_write" },
    });
    if (!customer) throw new CustomerFailure("not_found", "Customer not found");
    let contact: CustomerContactEntity;
    if (existing) {
      const found = await this.contacts().findOneBy({
        id: existing.id,
        customerId,
        deletedAt: IsNull(),
      });
      if (!found) throw new CustomerFailure("not_found", "Contact not found");
      if (found.version !== existing.version)
        throw new CustomerFailure("conflict", "Version conflict");
      if (
        customer.kind === "organization" &&
        found.isPrimary &&
        !value.isPrimary
      )
        throw new CustomerFailure(
          "conflict",
          "Organization requires a primary contact",
        );
      contact = found;
    } else {
      contact = this.contacts().create({
        customerId,
        tenantId: context.tenant,
        createdBy: context.actor,
        createdAt: context.eventTime,
      });
    }
    if (value.isPrimary) {
      const previous = await this.contacts().findOneBy({
        customerId,
        isPrimary: true,
        deletedAt: IsNull(),
      });
      if (previous && previous.id !== contact.id) {
        previous.isPrimary = false;
        previous.updatedAt = context.eventTime;
        previous.updatedBy = context.actor;
        previous.version = (BigInt(previous.version) + 1n).toString();
        await this.contacts().save(previous);
      }
    }
    Object.assign(contact, value);
    if (existing) {
      contact.updatedAt = context.eventTime;
      contact.updatedBy = context.actor;
      contact.version = (BigInt(contact.version) + 1n).toString();
    }
    return publicContact(await this.contacts().save(contact));
  }
}

function publicCustomer(customer: CustomerEntity) {
  return {
    id: customer.id,
    kind: customer.kind,
    firstName: customer.firstName,
    lastName: customer.lastName,
    organizationName: customer.organizationName,
    phone: customer.phone,
    email: customer.email,
    status: customer.status,
    version: customer.version,
  };
}
function publicContact(contact: CustomerContactEntity) {
  return {
    id: contact.id,
    fullName: contact.fullName,
    phone: contact.phone,
    email: contact.email,
    isPrimary: contact.isPrimary,
    version: contact.version,
  };
}
