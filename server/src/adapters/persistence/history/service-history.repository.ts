import { EntityManager } from "typeorm";
import { StaffContextService } from "../../../application/staff-context/service";
import { VisitFailure } from "../../../application/visit/service";
import { AppointmentSelection } from "../../../ports/appointment";
import {
  AssociationFilter,
  HistoryAssociation,
  HistorySubject,
  ServiceHistoryReader,
} from "../../../ports/service-history";
import { VisitFilter } from "../../../ports/visit";
import { CustomerEntity } from "../orm/customer.entity";
import { ScopedDataSource } from "../orm/runtime-sources";
import { getVerifiedRepository } from "../orm/tenant-scope";
import { VehicleCustomerEntity } from "../orm/vehicle-customer.entity";
import { VehicleEntity } from "../orm/vehicle.entity";
import { permissionAllowed } from "../permissions/orm-permission-security";
import { withStaffContextRead } from "../staff-context/read";
import { VisitRepository } from "../visit/visit.repository";

export class ScopedServiceHistory implements ServiceHistoryReader {
  constructor(
    private readonly context: StaffContextService,
    private readonly source: ScopedDataSource<"tenant">,
  ) {}

  private read<T>(
    s: AppointmentSelection,
    subject: HistorySubject,
    relatedPermission: "customer.read" | "vehicle.read" | "visit.read",
    work: (manager: EntityManager, visits: VisitRepository) => Promise<T>,
  ) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      async (manager) => {
        const visits = new VisitRepository(manager, s.location);
        await visits.historyPermission();
        const subjectPermission =
          subject.kind === "customer" ? "customer.read" : "vehicle.read";
        if (
          !(await permissionAllowed(manager, subjectPermission)) ||
          !(await permissionAllowed(manager, relatedPermission))
        )
          throw new VisitFailure("forbidden");

        const entity =
          subject.kind === "customer" ? CustomerEntity : VehicleEntity;
        const exists = await getVerifiedRepository(manager, entity)
          .createQueryBuilder("subject")
          .where("subject.id = :id AND subject.deletedAt IS NULL", {
            id: subject.id,
          })
          .getExists();
        if (!exists) throw new VisitFailure("not_found");
        return work(manager, visits);
      },
    );
  }

  visits(
    s: AppointmentSelection,
    subject: HistorySubject,
    filter: VisitFilter,
  ) {
    return this.read(s, subject, "visit.read", (_manager, visits) =>
      visits.history(subject, filter),
    );
  }

  associations(
    s: AppointmentSelection,
    subject: HistorySubject,
    filter: AssociationFilter,
  ) {
    const relatedPermission =
      subject.kind === "customer" ? "vehicle.read" : "customer.read";
    return this.read(s, subject, relatedPermission, (manager) => {
      const key =
        subject.kind === "customer" ? "link.customerId" : "link.vehicleId";
      // A historical association retains both references after a master row
      // is deleted. Project only the display identity, not contact details.
      const query = getVerifiedRepository(manager, VehicleCustomerEntity)
        .createQueryBuilder("link")
        .innerJoin(
          CustomerEntity,
          "customer",
          "customer.id = link.customerId AND customer.tenantId = link.tenantId",
        )
        .innerJoin(
          VehicleEntity,
          "vehicle",
          "vehicle.id = link.vehicleId AND vehicle.tenantId = link.tenantId",
        )
        .select("link.id", "id")
        .addSelect("link.customerId", "customerId")
        .addSelect("customer.kind", "customerKind")
        .addSelect(
          "COALESCE(customer.organizationName, concat_ws(' ', customer.firstName, customer.lastName))",
          "customerName",
        )
        .addSelect("customer.deletedAt IS NOT NULL", "customerDeleted")
        .addSelect("link.vehicleId", "vehicleId")
        .addSelect("vehicle.plate", "plate")
        .addSelect("vehicle.deletedAt IS NOT NULL", "vehicleDeleted")
        .addSelect(
          `to_char(link.validFrom AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
          "validFrom",
        )
        .addSelect(
          `to_char(link.validTo AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
          "validTo",
        )
        .where(`${key} = :subjectId`, { subjectId: subject.id });
      if (filter.state === "current") query.andWhere("link.validTo IS NULL");
      if (filter.state === "prior") query.andWhere("link.validTo IS NOT NULL");
      return query
        .orderBy("link.validFrom", "DESC")
        .addOrderBy("link.id", "DESC")
        .limit(filter.limit)
        .offset(filter.offset)
        .getRawMany<HistoryAssociation>();
    });
  }
}
