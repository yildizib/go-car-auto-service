import { EntityManager } from "typeorm";
import { StaffContextService } from "../../../application/staff-context/service";
import { AppointmentSelection } from "../../../ports/appointment";
import { AuditRecord } from "../../../ports/audit-inspection";
import {
  TimelineFilter,
  VisitTimelinePort,
} from "../../../ports/visit-timeline";
import { AuditEventEntity } from "../orm/work-media.entity";
import { ScopedDataSource } from "../orm/runtime-sources";
import { getVerifiedRepository } from "../orm/tenant-scope";
import { withStaffContextRead } from "../staff-context/read";
import { VisitRepository } from "./visit.repository";

export class ScopedVisitTimeline implements VisitTimelinePort {
  constructor(
    private readonly context: StaffContextService,
    private readonly source: ScopedDataSource<"tenant">,
  ) {}

  private read<T>(
    s: AppointmentSelection,
    visitId: string,
    work: (manager: EntityManager) => Promise<T>,
  ) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.request,
      async (manager) => {
        // Reuse the existing tenant-wide visit authorization and visibility
        // rules; the returned visit data is never included in the timeline.
        const visits = new VisitRepository(manager, s.location);
        await visits.historyPermission();
        await visits.detail(visitId);
        return work(manager);
      },
    );
  }

  private async records(
    manager: EntityManager,
    tenant: string,
    visitId: string,
    requests: string[],
  ): Promise<AuditRecord[]> {
    if (!requests.length) return [];
    const { raw, entities } = await getVerifiedRepository(
      manager,
      AuditEventEntity,
    )
      .createQueryBuilder("event")
      .where("event.tenantId = :tenant AND event.visitId = :visitId", {
        tenant,
        visitId,
      })
      .andWhere("event.requestId IN (:...requests)", { requests })
      .addSelect(
        `to_char(event.createdAt AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        "created_at_utc",
      )
      .orderBy("event.createdAt", "DESC")
      .addOrderBy("event.id", "DESC")
      .getRawAndEntities<{ created_at_utc: string }>();
    return entities.map((event, index) => ({
      ...event,
      createdAt: raw[index].created_at_utc,
    }));
  }

  list(s: AppointmentSelection, visitId: string, filter: TimelineFilter) {
    return this.read(s, visitId, async (manager) => {
      // Scope before grouping: identical request IDs in other visits or tenants
      // must neither contribute events nor influence ordering or pagination.
      const query = getVerifiedRepository(manager, AuditEventEntity)
        .createQueryBuilder("event")
        .select("event.requestId", "request_id")
        .addSelect("MAX(event.createdAt)", "last_time")
        .addSelect("MAX(event.id)", "last_id")
        .addSelect(
          `to_char(MAX(event.createdAt) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
          "last_time_utc",
        )
        .where("event.tenantId = :tenant AND event.visitId = :visitId", {
          tenant: s.tenant,
          visitId,
        })
        .groupBy("event.requestId");
      if (filter.from)
        query.andHaving("MAX(event.createdAt) >= :from", { from: filter.from });
      if (filter.to)
        query.andHaving("MAX(event.createdAt) < :to", { to: filter.to });
      if (filter.cursor)
        query.andHaving(
          "(MAX(event.createdAt), MAX(event.id)) < (CAST(:cursorTime AS timestamptz), CAST(:cursorId AS bigint))",
          {
            cursorTime: filter.cursor.createdAt,
            cursorId: filter.cursor.eventId,
          },
        );
      const groups = await query
        .orderBy("last_time", "DESC")
        .addOrderBy("last_id", "DESC")
        .limit(filter.limit + 1)
        .getRawMany<{
          request_id: string;
          last_time_utc: string;
          last_id: string;
        }>();
      const page = groups.slice(0, filter.limit);
      const requests = page.map((row) => row.request_id);
      const records = await this.records(manager, s.tenant, visitId, requests);
      const order = new Map(requests.map((id, index) => [id, index]));
      const last = page.at(-1);
      return {
        records: records.sort(
          (a, b) => order.get(a.requestId)! - order.get(b.requestId)!,
        ),
        next:
          groups.length > filter.limit && last
            ? { createdAt: last.last_time_utc, eventId: last.last_id }
            : null,
      };
    });
  }

  detail(s: AppointmentSelection, visitId: string, requestId: string) {
    return this.read(s, visitId, (manager) =>
      this.records(manager, s.tenant, visitId, [requestId]),
    );
  }
}
