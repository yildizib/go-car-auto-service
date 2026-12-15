import { EntityManager, IsNull } from "typeorm";
import { IntakeFailure } from "../../../application/intake/service";
import { StaffAuthService } from "../../../application/staff-auth/service";
import { StaffContextService } from "../../../application/staff-context/service";
import { AppointmentSelection } from "../../../ports/appointment";
import {
  IntakeCaptureInput,
  IntakeInput,
  IntakePort,
} from "../../../ports/intake";
import { AppointmentEntity } from "../orm/appointment.entity";
import { CustomerEntity } from "../orm/customer.entity";
import { ServiceVisitEntity } from "../orm/service-visit.entity";
import { VehicleCustomerEntity } from "../orm/vehicle-customer.entity";
import { VehicleEntity } from "../orm/vehicle.entity";
import { VisitHandoverEntity } from "../orm/visit-handover.entity";
import { TenantMembershipEntity } from "../orm/tenant-membership.entity";
import {
  IntakeCaptureEntity,
  VisitMediaEntity,
} from "../orm/work-media.entity";
import { ScopedDataSource } from "../orm/runtime-sources";
import { getVerifiedRepository } from "../orm/tenant-scope";
import {
  lockTenantAdministration,
  permissionAllowed,
  permissionWriteContext,
} from "../permissions/orm-permission-security";
import { withStaffContextRead } from "../staff-context/read";
import { withStaffContextWrite } from "../staff-context/write";

async function resolveCustomerVehicle(
  manager: EntityManager,
  customerId: string,
  vehicleId: string,
  write: boolean,
) {
  const lock = write ? { mode: "pessimistic_write" as const } : undefined;
  // Lock the vehicle first for compatibility with association changes and pickup.
  const vehicle = await getVerifiedRepository(manager, VehicleEntity).findOne({
    where: { id: vehicleId, deletedAt: IsNull() },
    lock,
  });
  if (!vehicle || vehicle.status !== "active")
    throw new IntakeFailure("not_found");
  const customer = await getVerifiedRepository(manager, CustomerEntity).findOne(
    {
      where: { id: customerId, deletedAt: IsNull() },
      lock,
    },
  );
  if (!customer || customer.status !== "active")
    throw new IntakeFailure("not_found");
  const link = await getVerifiedRepository(
    manager,
    VehicleCustomerEntity,
  ).findOneBy({
    vehicleId: vehicle.id,
    customerId: customer.id,
    validTo: IsNull(),
  });
  if (!link) throw new IntakeFailure("conflict");
  return { customer, vehicle };
}
function customerName(customer: CustomerEntity) {
  return customer.kind === "organization"
    ? customer.organizationName!
    : [customer.firstName, customer.lastName].filter(Boolean).join(" ");
}

export class ScopedIntake implements IntakePort {
  constructor(
    private readonly context: StaffContextService,
    private readonly auth: StaffAuthService,
    private readonly source: ScopedDataSource<"tenant">,
  ) {}
  confirmCapture(
    s: AppointmentSelection,
    visitId: string,
    input: Required<IntakeCaptureInput>,
  ) {
    return withStaffContextWrite(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      "intake.capture.confirm",
      async (manager, verifySession) => {
        const context = await permissionWriteContext(manager);
        await lockTenantAdministration(manager, context.tenant);
        if (
          !(await permissionAllowed(manager, "visit.read")) ||
          !(await permissionAllowed(manager, "visit.create", s.location)) ||
          !(await permissionAllowed(manager, "vehicle.read"))
        )
          throw new IntakeFailure("forbidden");
        const visit = await getVerifiedRepository(
          manager,
          ServiceVisitEntity,
        ).findOne({
          where: { tenantId: context.tenant, id: visitId },
          lock: { mode: "pessimistic_write" },
        });
        if (!visit) throw new IntakeFailure("not_found");
        if (visit.locationId !== s.location)
          throw new IntakeFailure("forbidden");
        const captures = getVerifiedRepository(manager, IntakeCaptureEntity);
        const stored = await captures.findOne({
          where: {
            tenantId: context.tenant,
            visitId,
            fieldName: input.fieldName,
          },
          order: { id: "ASC" },
        });
        if (stored) {
          if (
            stored.createdBy !== context.actor ||
            stored.decision !== input.decision ||
            stored.confirmedValue !== input.confirmedValue ||
            stored.ocrCandidate !== input.ocrCandidate ||
            stored.assetId !== input.assetId
          )
            throw new IntakeFailure("conflict");
          await verifySession();
          return this.captureResponse(stored);
        }
        if (visit.status !== "open") throw new IntakeFailure("conflict");
        const vehicle =
          input.fieldName === "vin"
            ? await getVerifiedRepository(manager, VehicleEntity).findOneBy({
                tenantId: context.tenant,
                id: visit.vehicleId,
                deletedAt: IsNull(),
              })
            : null;
        const actual = {
          plate: visit.plateSnapshot,
          vin: vehicle?.vin,
          odometer: visit.odometerKm?.toString(),
        }[input.fieldName];
        if (actual !== input.confirmedValue)
          throw new IntakeFailure("conflict");
        if (
          input.assetId !== null &&
          !(await getVerifiedRepository(manager, VisitMediaEntity).existsBy({
            tenantId: context.tenant,
            visitId,
            assetId: input.assetId,
            purpose: "intake",
            deletedAt: IsNull(),
          }))
        )
          throw new IntakeFailure("not_found");
        await verifySession();
        const row = await captures.save(
          captures.create({
            ...input,
            tenantId: context.tenant,
            visitId,
            createdAt: context.eventTime,
            createdBy: context.actor,
          }),
        );
        return this.captureResponse(row);
      },
    );
  }
  private captureResponse(row: IntakeCaptureEntity) {
    return {
      id: row.id,
      visitId: row.visitId,
      fieldName: row.fieldName as IntakeCaptureInput["fieldName"],
      decision: row.decision as IntakeCaptureInput["decision"],
      confirmedValue: row.confirmedValue,
      ocrCandidate: row.ocrCandidate,
      assetId: row.assetId,
      createdAt: row.createdAt.toISOString(),
      createdBy: row.createdBy,
    };
  }
  preview(s: AppointmentSelection, id: string) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      async (manager) => {
        if (!(await permissionAllowed(manager, "appointment.read")))
          throw new IntakeFailure("forbidden");
        const a = await getVerifiedRepository(
          manager,
          AppointmentEntity,
        ).findOneBy({ id, deletedAt: IsNull() });
        if (!a) throw new IntakeFailure("not_found");
        return {
          appointmentId: a.id,
          version: a.version,
          locationId: a.locationId,
          customerId: a.customerId,
          vehicleId: a.vehicleId,
          contactName: a.contactName,
          contactPhone: a.contactPhone,
          complaint: a.reason,
          plateHint: a.plateHint,
          canConvert: a.status === "scheduled" && a.locationId === s.location,
        };
      },
    );
  }
  walkInPreview(
    s: AppointmentSelection,
    customerId: string,
    vehicleId: string,
  ) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      async (manager) => {
        if (
          !(await permissionAllowed(manager, "visit.create", s.location)) ||
          !(await permissionAllowed(manager, "customer.read")) ||
          !(await permissionAllowed(manager, "vehicle.read"))
        )
          throw new IntakeFailure("forbidden");
        const { customer, vehicle } = await resolveCustomerVehicle(
          manager,
          customerId,
          vehicleId,
          false,
        );
        return {
          customerId: customer.id,
          vehicleId: vehicle.id,
          customerName: customerName(customer),
          plate: vehicle.plate,
          vin: vehicle.vin,
          locationId: s.location,
        };
      },
    );
  }
  async create(s: AppointmentSelection, input: IntakeInput) {
    const identity = await this.auth.currentIdentity(s.token, true);
    return withStaffContextWrite(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      "visit.create",
      async (manager) => {
        const context = await permissionWriteContext(manager);
        if (context.actor !== identity.actorId)
          throw new IntakeFailure("forbidden");
        await lockTenantAdministration(manager, context.tenant);
        if (
          !(await permissionAllowed(manager, "visit.create", s.location)) ||
          (input.appointmentId &&
            !(await permissionAllowed(
              manager,
              "appointment.update",
              s.location,
            )))
        )
          throw new IntakeFailure("forbidden");
        const membership = await getVerifiedRepository(
          manager,
          TenantMembershipEntity,
        ).findOneBy({
          tenantId: context.tenant,
          userId: identity.userId,
          status: "active",
        });
        if (!membership) throw new IntakeFailure("forbidden");
        const { customer, vehicle } = await resolveCustomerVehicle(
          manager,
          input.customerId,
          input.vehicleId,
          true,
        );
        const appointments = getVerifiedRepository(manager, AppointmentEntity);
        if (input.appointmentId) {
          const visible = await appointments.findOneBy({
            id: input.appointmentId,
            deletedAt: IsNull(),
          });
          if (!visible) throw new IntakeFailure("not_found");
          if (visible.locationId !== s.location)
            throw new IntakeFailure("forbidden");
          const appointment = await appointments.findOne({
            where: { id: input.appointmentId, deletedAt: IsNull() },
            lock: { mode: "pessimistic_write" },
          });
          if (!appointment) throw new IntakeFailure("not_found");
          if (appointment.locationId !== s.location)
            throw new IntakeFailure("forbidden");
          if (
            appointment.status !== "scheduled" ||
            appointment.version !== input.appointmentVersion
          )
            throw new IntakeFailure("conflict");
          await appointments.update(
            { id: appointment.id },
            {
              status: "converted",
              version: (BigInt(appointment.version) + 1n).toString(),
              updatedAt: context.eventTime,
              updatedBy: context.actor,
            },
          );
        }
        const visits = getVerifiedRepository(manager, ServiceVisitEntity);
        const visit = await visits.save(
          visits.create({
            tenantId: context.tenant,
            locationId: s.location,
            customerId: customer.id,
            vehicleId: vehicle.id,
            appointmentId: input.appointmentId ?? null,
            customerNameSnapshot: customerName(customer),
            plateSnapshot: vehicle.plate,
            complaint: input.complaint.trim(),
            odometerKm: input.odometerKm ?? null,
            odometerUnavailableReason:
              input.odometerUnavailableReason?.trim() || null,
            status: "open",
            createdAt: context.eventTime,
            createdBy: context.actor,
          }),
        );
        const handovers = getVerifiedRepository(manager, VisitHandoverEntity);
        await handovers.save(
          handovers.create({
            tenantId: context.tenant,
            visitId: visit.id,
            kind: "dropoff",
            personName: input.dropOff.name.trim(),
            personPhone: input.dropOff.phone.trim(),
            nationalId: input.dropOff.nationalId?.trim() || null,
            email: input.dropOff.email?.trim() || null,
            staffUserId: membership.userId,
            createdAt: context.eventTime,
            createdBy: context.actor,
          }),
        );
        const result = await getVerifiedRepository(manager, ServiceVisitEntity)
          .createQueryBuilder("visit")
          .select("visit.id", "id")
          .addSelect("visit.version", "version")
          .addSelect("visit.locationId", "locationId")
          .addSelect("visit.customerId", "customerId")
          .addSelect("visit.vehicleId", "vehicleId")
          .addSelect("visit.appointmentId", "appointmentId")
          .addSelect("visit.status", "status")
          .addSelect(
            `to_char(visit.createdAt AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
            "createdAt",
          )
          .where("visit.id = :id", { id: visit.id })
          .getRawOne();
        if (!result) throw new Error("Created visit unavailable");
        return result;
      },
    );
  }
}
