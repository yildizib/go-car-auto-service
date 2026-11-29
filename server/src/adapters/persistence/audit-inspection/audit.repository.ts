import { EntityManager, SelectQueryBuilder } from "typeorm";
import { StaffContextService } from "../../../application/staff-context/service";
import {
  AuditFilters,
  AuditInspectionPort,
  AuditRecord,
  AuditSelection,
} from "../../../ports/audit-inspection";
import { AuditEventEntity } from "../orm/work-media.entity";
import { ScopedDataSource } from "../orm/runtime-sources";
import { getVerifiedRepository } from "../orm/tenant-scope";
import { permissionAllowed } from "../permissions/orm-permission-security";
import { withStaffContextRead } from "../staff-context/read";
import { AuditForbidden } from "../../../application/audit-inspection/service";

export class ScopedAuditInspection implements AuditInspectionPort {
  constructor(
    private readonly context: StaffContextService,
    private readonly source: ScopedDataSource<"tenant">,
  ) {}

  private read<T>(
    selection: AuditSelection,
    work: (manager: EntityManager) => Promise<T>,
  ) {
    return withStaffContextRead(
      this.context,
      this.source,
      selection.token,
      selection.tenant,
      selection.location,
      selection.requestId,
      async (manager) => {
        if (
          !(await permissionAllowed(manager, "audit.read", selection.location))
        ) {
          throw new AuditForbidden();
        }
        return work(manager);
      },
    );
  }

  private async records(
    query: SelectQueryBuilder<AuditEventEntity>,
  ): Promise<AuditRecord[]> {
    const { raw, entities } = await query
      .addSelect(
        `to_char(event.createdAt AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        "created_at_utc",
      )
      .getRawAndEntities<{ created_at_utc: string }>();
    return entities.map((event, index) => ({
      ...event,
      createdAt: raw[index].created_at_utc,
    }));
  }

  list(
    selection: AuditSelection,
    filters: AuditFilters,
    limit: number,
    offset: number,
  ) {
    return this.read(selection, async (manager) => {
      const query = getVerifiedRepository(manager, AuditEventEntity)
        .createQueryBuilder("event")
        .where("event.tenantId = :tenant", { tenant: selection.tenant });
      if (filters.actorId)
        query.andWhere("event.createdBy = :actorId", {
          actorId: filters.actorId,
        });
      if (filters.from)
        query.andWhere("event.createdAt >= :from", { from: filters.from });
      if (filters.to)
        query.andWhere("event.createdAt < :to", { to: filters.to });
      if (filters.locationId)
        query.andWhere("event.locationId = :locationId", {
          locationId: filters.locationId,
        });
      if (filters.subjectType)
        query.andWhere("event.subjectType = :subjectType", {
          subjectType: filters.subjectType,
        });
      if (filters.subjectId)
        query.andWhere("event.subjectId = :subjectId", {
          subjectId: filters.subjectId,
        });
      if (filters.action)
        query.andWhere("event.action = :action", { action: filters.action });
      if (filters.requestId)
        query.andWhere("event.requestId = :requestId", {
          requestId: filters.requestId,
        });
      if (filters.reason)
        query.andWhere("POSITION(:reason IN event.reason) > 0", {
          reason: filters.reason,
        });
      // Only scalar strings in these explicitly permitted top-level fields are
      // searchable. Nested objects and all other keys are never inspected.
      for (const [column, value] of [
        ["beforeData", filters.before],
        ["afterData", filters.after],
      ] as const) {
        if (value) {
          const terms = ["status", "name", "display_name"].map(
            (key) =>
              `(jsonb_typeof(event.${column} -> '${key}') = 'string' AND POSITION(:${column} IN event.${column} ->> '${key}') > 0)`,
          );
          query.andWhere(`(${terms.join(" OR ")})`, { [column]: value });
        }
      }
      return this.records(
        query
          .orderBy("event.createdAt", "DESC")
          .addOrderBy("event.id", "DESC")
          .take(limit)
          .skip(offset),
      );
    });
  }

  detail(selection: AuditSelection, id: string) {
    return this.read(selection, async (manager) => {
      const records = await this.records(
        getVerifiedRepository(manager, AuditEventEntity)
          .createQueryBuilder("event")
          .where("event.tenantId = :tenant AND event.id = :id", {
            tenant: selection.tenant,
            id,
          }),
      );
      return records[0] ?? null;
    });
  }
}
