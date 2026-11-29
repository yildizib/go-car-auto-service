import { QueryRunner } from "typeorm";
import {
  SupportSessionAccess,
  SupportSessionConflict,
  SupportSessionRecord,
  SupportSessionUnauthorized,
  SupportSessionsPort,
} from "../../../ports/support-sessions";
import {
  isVerifiedSupportLifecycleSource,
  ScopedDataSource,
} from "../orm/runtime-sources";
import { isSourcePoisoned, poisonSource } from "../orm/source-health";

const inflight = new WeakMap<
  ScopedDataSource<"supportLifecycle">["dataSource"],
  number
>();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[1-9][0-9]{0,18}$/.test(value) &&
  BigInt(value) <= 9223372036854775807n;

export class OrmSupportSessions implements SupportSessionsPort {
  constructor(
    private readonly source: ScopedDataSource<"supportLifecycle">,
    private readonly role: string,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async list(
    access: SupportSessionAccess,
    filter: { tenantId?: string; limit: number; offset: number },
  ) {
    if (
      !filter ||
      (filter.tenantId !== undefined && !id(filter.tenantId)) ||
      !Number.isInteger(filter.limit) ||
      filter.limit < 1 ||
      filter.limit > 100 ||
      !Number.isInteger(filter.offset) ||
      filter.offset < 0 ||
      filter.offset > 1000000
    )
      throw new Error("Invalid support filter");
    return this.run(
      access,
      "list",
      filter.tenantId ?? null,
      null,
      null,
      null,
      filter.limit,
      filter.offset,
    );
  }

  async open(
    access: SupportSessionAccess,
    input: { tenantId: string; reason: string; durationMinutes: number },
  ) {
    if (
      !input ||
      !id(input.tenantId) ||
      typeof input.reason !== "string" ||
      !input.reason.trim() ||
      input.reason.length > 1000 ||
      !Number.isInteger(input.durationMinutes) ||
      input.durationMinutes < 1 ||
      input.durationMinutes > 60
    )
      throw new Error("Invalid support input");
    const rows = await this.run(
      access,
      "open",
      input.tenantId,
      null,
      input.reason,
      input.durationMinutes,
      null,
      null,
    );
    if (rows.length !== 1) throw new Error("Support lifecycle unavailable");
    return rows[0];
  }

  async end(access: SupportSessionAccess, supportId: string) {
    if (!id(supportId)) throw new Error("Invalid support ID");
    try {
      const rows = await this.run(
        access,
        "end",
        null,
        supportId,
        null,
        null,
        null,
        null,
      );
      if (rows.length !== 1) throw new Error("Support lifecycle unavailable");
      return rows[0];
    } catch (error) {
      if (error instanceof SupportSessionNotFound) return null;
      throw error;
    }
  }

  private async run(
    access: SupportSessionAccess,
    operation: string,
    tenant: string | null,
    support: string | null,
    reason: string | null,
    minutes: number | null,
    limit: number | null,
    offset: number | null,
  ): Promise<SupportSessionRecord[]> {
    if (
      !isVerifiedSupportLifecycleSource(this.source, this.role) ||
      !access ||
      !/^[A-Za-z0-9_-]{43}$/.test(access.token) ||
      !uuid.test(access.requestId) ||
      isSourcePoisoned(this.source.dataSource)
    )
      throw new SupportSessionUnauthorized();
    let runner: QueryRunner | undefined;
    let rows: SupportSessionRecord[] | undefined;
    let failed: unknown;
    let commitStarted = false;
    let committed = false;
    try {
      const time = this.clock();
      if (!(time instanceof Date) || !Number.isFinite(time.getTime()))
        throw new Error("Invalid clock");
      runner = this.source.dataSource.createQueryRunner();
      inflight.set(
        this.source.dataSource,
        (inflight.get(this.source.dataSource) ?? 0) + 1,
      );
      await runner.connect();
      if (isSourcePoisoned(this.source.dataSource))
        throw new Error("Source unavailable");
      await runner.query("DISCARD ALL");
      await runner.startTransaction("READ COMMITTED");
      const [identity] = await runner.query("SELECT current_user AS name");
      if (identity?.name !== this.role) throw new Error("Role unavailable");
      const raw: unknown[] = await runner.query(
        `SELECT id,tenant_id,reason,
          to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
          to_char(expires_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS expires_at,
          to_char(ended_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ended_at
          FROM support_session_lifecycle($1,$2,$3::bigint,$4::bigint,$5,$6::integer,$7::integer,$8::integer,$9::uuid,$10::timestamptz)`,
        [
          access.token,
          operation,
          tenant,
          support,
          reason,
          minutes,
          limit,
          offset,
          access.requestId,
          time.toISOString(),
        ],
      );
      rows = raw.map(parseRow);
      if (operation !== "list" && rows.length !== 1)
        throw new Error("Invalid result");
      if (isSourcePoisoned(this.source.dataSource))
        throw new Error("Source unavailable");
      commitStarted = true;
      await runner.commitTransaction();
      committed = true;
    } catch (error) {
      failed = error;
      if (commitStarted && !committed) poisonSource(this.source.dataSource);
      try {
        if (runner?.isTransactionActive) await runner.rollbackTransaction();
      } catch {
        poisonSource(this.source.dataSource);
      }
    }
    if (runner) {
      try {
        await runner.query("DISCARD ALL");
      } catch {
        poisonSource(this.source.dataSource);
      }
      try {
        await runner.release();
      } catch {
        poisonSource(this.source.dataSource);
      }
      const remaining = (inflight.get(this.source.dataSource) ?? 1) - 1;
      inflight.set(this.source.dataSource, remaining);
      if (!remaining && isSourcePoisoned(this.source.dataSource)) {
        try {
          await this.source.dataSource.destroy();
        } catch {
          /* fail closed */
        }
      }
    }
    if (isSourcePoisoned(this.source.dataSource))
      throw new Error("Support lifecycle unavailable");
    if (failed) {
      if (typeof failed === "object" && failed !== null && "code" in failed) {
        if (failed.code === "28000") throw new SupportSessionUnauthorized();
        if (failed.code === "P0001") throw new SupportSessionConflict();
        if (failed.code === "P0002") {
          if (operation === "open") throw new SupportSessionConflict();
          throw new SupportSessionNotFound();
        }
      }
      throw new Error("Support lifecycle unavailable");
    }
    if (!committed || !rows) throw new Error("Support lifecycle unavailable");
    return rows;
  }
}

class SupportSessionNotFound extends Error {}

function parseRow(value: unknown): SupportSessionRecord {
  if (!value || typeof value !== "object")
    throw new Error("Invalid support record");
  const row = value as Record<string, unknown>;
  if (
    !id(row.id) ||
    !id(row.tenant_id) ||
    typeof row.reason !== "string" ||
    !utc(row.created_at) ||
    !utc(row.expires_at) ||
    (row.ended_at !== null && !utc(row.ended_at))
  )
    throw new Error("Invalid support record");
  return {
    id: row.id,
    tenantId: row.tenant_id,
    reason: row.reason,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    endedAt: row.ended_at as string | null,
  };
}

function utc(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value)
  );
}
