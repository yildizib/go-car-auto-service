import { QueryRunner } from "typeorm";
import {
  AuditedTenantSummary,
  SupportReadPort,
} from "../../../ports/support-read";
import {
  isVerifiedSupportSource,
  ScopedDataSource,
} from "../orm/runtime-sources";
import { isSourcePoisoned, poisonSource } from "../orm/source-health";

const inflight = new WeakMap<
  ScopedDataSource<"support">["dataSource"],
  number
>();
const maxBigint = "9223372036854775807";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const token = /^[A-Za-z0-9_-]{43}$/;

export class OrmSupportRead implements SupportReadPort {
  constructor(
    private readonly source: ScopedDataSource<"support">,
    private readonly expectedRole: string,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async readTenantSummary(request: {
    accessToken: string;
    supportSessionId: string;
    requestId: string;
  }): Promise<AuditedTenantSummary> {
    if (
      !isVerifiedSupportSource(this.source, this.expectedRole) ||
      !/^[a-z][a-z0-9_]{0,62}$/.test(this.expectedRole) ||
      !request ||
      !token.test(request.accessToken) ||
      !positiveBigint(request.supportSessionId) ||
      !uuid.test(request.requestId)
    )
      throw new Error("Support read unavailable");
    if (isSourcePoisoned(this.source.dataSource))
      throw new Error("Support read unavailable");

    let eventTime: Date;
    try {
      eventTime = this.clock();
    } catch {
      throw new Error("Support read unavailable");
    }
    if (!(eventTime instanceof Date) || !Number.isFinite(eventTime.getTime()))
      throw new Error("Support read unavailable");

    let runner: QueryRunner | undefined;
    let result: AuditedTenantSummary | undefined;
    let committed = false;
    let commitStarted = false;
    let unknown = false;
    let failed = false;
    try {
      runner = this.source.dataSource.createQueryRunner();
      increment(this.source);
      await runner.connect();
      if (isSourcePoisoned(this.source.dataSource))
        throw new Error("Support source unavailable");
      await runner.query("DISCARD ALL");
      await runner.startTransaction("READ COMMITTED");
      const [identity] = await runner.query("SELECT current_user AS name");
      if (identity?.name !== this.expectedRole)
        throw new Error("Support role unavailable");
      const rows: unknown[] = await runner.query(
        "SELECT * FROM support_tenant_summary($1,$2::bigint,$3::uuid,$4::timestamptz)",
        [
          request.accessToken,
          request.supportSessionId,
          request.requestId,
          eventTime.toISOString(),
        ],
      );
      result = summary(rows);
      if (isSourcePoisoned(this.source.dataSource))
        throw new Error("Support source unavailable");
      commitStarted = true;
      if (isSourcePoisoned(this.source.dataSource))
        throw new Error("Support source unavailable");
      await runner.commitTransaction();
      committed = true;
    } catch {
      failed = true;
      if (commitStarted && !committed) {
        unknown = true;
        poisonSource(this.source.dataSource);
      }
      try {
        if (runner?.isTransactionActive) await runner.rollbackTransaction();
      } catch {
        unknown = true;
        poisonSource(this.source.dataSource);
      }
    }

    if (runner) {
      try {
        await runner.query("DISCARD ALL");
      } catch {
        unknown = committed || unknown;
        poisonSource(this.source.dataSource);
      }
      try {
        await runner.release();
      } catch {
        unknown = committed || unknown;
        poisonSource(this.source.dataSource);
      }
      await decrement(this.source);
    }

    if (isSourcePoisoned(this.source.dataSource)) unknown = true;
    if (failed || unknown || !result) {
      if (unknown) throw new Error("Support read outcome unknown");
      throw new Error("Support read unavailable");
    }
    return result;
  }
}

function summary(rows: unknown[]): AuditedTenantSummary {
  if (rows.length !== 1 || !rows[0] || typeof rows[0] !== "object")
    throw new Error("Invalid support result");
  const row = rows[0] as Record<string, unknown>;
  if (
    !positiveBigint(row.id) ||
    typeof row.name !== "string" ||
    typeof row.status !== "string" ||
    typeof row.default_locale !== "string"
  )
    throw new Error("Invalid support result");
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    defaultLocale: row.default_locale,
  };
}

function increment(source: ScopedDataSource<"support">): void {
  inflight.set(source.dataSource, (inflight.get(source.dataSource) ?? 0) + 1);
}

async function decrement(source: ScopedDataSource<"support">): Promise<void> {
  const remaining = (inflight.get(source.dataSource) ?? 1) - 1;
  inflight.set(source.dataSource, remaining);
  if (isSourcePoisoned(source.dataSource) && remaining === 0) {
    try {
      await source.dataSource.destroy();
    } catch {
      /* A poisoned source must remain unavailable even if destruction fails. */
    }
  }
}

function positiveBigint(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[1-9][0-9]*$/.test(value) &&
    (value.length < maxBigint.length ||
      (value.length === maxBigint.length && value <= maxBigint))
  );
}
