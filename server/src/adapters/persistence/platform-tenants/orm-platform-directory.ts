import { QueryRunner } from "typeorm";
import {
  PlatformTenantConflict,
  PlatformTenantUnauthorized,
} from "../../../application/platform-tenants/service";
import { tokenHash } from "../../../domain/staff-auth/password";
import {
  PlatformTenantAccess,
  PlatformTenantSummary,
  PlatformTenantsPort,
  ProvisionTenantInput,
} from "../../../ports/platform-tenants";
import {
  isVerifiedDirectorySource,
  ScopedDataSource,
} from "../orm/runtime-sources";
import { isSourcePoisoned, poisonSource } from "../orm/source-health";

const inflight = new WeakMap<
  ScopedDataSource<"directory">["dataSource"],
  number
>();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class OrmPlatformDirectory implements PlatformTenantsPort {
  constructor(
    private readonly source: ScopedDataSource<"directory">,
    private readonly expectedRole: string,
  ) {}

  async list(access: PlatformTenantAccess, limit: number, offset: number) {
    return this.read(access, null, limit, offset);
  }

  async detail(access: PlatformTenantAccess, id: string) {
    if (!/^[1-9][0-9]{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n)
      throw new Error("Invalid tenant ID");
    return (await this.read(access, id, 1, 0))[0] ?? null;
  }

  async create(
    access: PlatformTenantAccess,
    input: ProvisionTenantInput,
  ): Promise<PlatformTenantSummary> {
    if (!input || typeof input !== "object")
      throw new Error("Invalid provisioning input");
    const rows = await this.read(access, null, 1, 0, input);
    if (rows.length !== 1) throw new Error("Invalid provisioning result");
    return rows[0];
  }

  private async read(
    access: PlatformTenantAccess,
    id: string | null,
    limit: number,
    offset: number,
    input?: ProvisionTenantInput,
  ): Promise<PlatformTenantSummary[]> {
    if (
      !isVerifiedDirectorySource(this.source, this.expectedRole) ||
      !/^[a-z][a-z0-9_]{0,62}$/.test(this.expectedRole) ||
      !access ||
      !tokenHash(access.token) ||
      !uuid.test(access.requestId) ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isInteger(offset) ||
      offset < 0 ||
      offset > 1000000 ||
      isSourcePoisoned(this.source.dataSource)
    )
      throw new PlatformTenantUnauthorized();
    let runner: QueryRunner | undefined;
    let result: PlatformTenantSummary[] | undefined;
    let failed: unknown;
    let startedCommit = false;
    let committed = false;
    try {
      runner = this.source.dataSource.createQueryRunner();
      inflight.set(
        this.source.dataSource,
        (inflight.get(this.source.dataSource) ?? 0) + 1,
      );
      await runner.connect();
      if (isSourcePoisoned(this.source.dataSource))
        throw new Error("Directory source unavailable");
      await runner.query("DISCARD ALL");
      await runner.startTransaction("READ COMMITTED");
      const [identity] = await runner.query("SELECT current_user AS name");
      if (identity?.name !== this.expectedRole)
        throw new Error("Directory role unavailable");
      const rows: unknown[] = input
        ? await runner.query(
            "SELECT * FROM platform_tenant_create($1,$2::uuid,$3::timestamptz,$4,$5,$6,$7,$8,$9)",
            [
              access.token,
              access.requestId,
              new Date().toISOString(),
              input.name,
              input.defaultLocale,
              input.locationName,
              input.adminLogin,
              input.adminName,
              input.passwordHash,
            ],
          )
        : await runner.query(
            "SELECT * FROM platform_tenant_directory($1,$2::bigint,$3::integer,$4::integer)",
            [access.token, id, limit, offset],
          );
      result = rows.map(parseRow);
      if (input && result.length !== 1)
        throw new Error("Invalid provisioning result");
      if (isSourcePoisoned(this.source.dataSource))
        throw new Error("Directory source unavailable");
      startedCommit = true;
      await runner.commitTransaction();
      committed = true;
    } catch (error) {
      failed = error;
      if (startedCommit && !committed) poisonSource(this.source.dataSource);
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
      const count = (inflight.get(this.source.dataSource) ?? 1) - 1;
      inflight.set(this.source.dataSource, count);
      if (count === 0 && isSourcePoisoned(this.source.dataSource)) {
        try {
          await this.source.dataSource.destroy();
        } catch {
          /* fail closed */
        }
      }
    }
    if (isSourcePoisoned(this.source.dataSource))
      throw new Error("Directory source unavailable");
    if (failed) {
      if (
        typeof failed === "object" &&
        failed !== null &&
        "code" in failed &&
        failed.code === "28000"
      )
        throw new PlatformTenantUnauthorized();
      if (
        typeof failed === "object" &&
        failed !== null &&
        "code" in failed &&
        failed.code === "23505"
      )
        throw new PlatformTenantConflict();
      throw new Error("Platform directory unavailable");
    }
    if (!committed || !result)
      throw new Error("Platform directory unavailable");
    return result;
  }
}

function parseRow(value: unknown): PlatformTenantSummary {
  if (!value || typeof value !== "object")
    throw new Error("Invalid directory result");
  const row = value as Record<string, unknown>;
  if (
    typeof row.id !== "string" ||
    !/^[1-9][0-9]{0,18}$/.test(row.id) ||
    typeof row.name !== "string" ||
    typeof row.status !== "string" ||
    typeof row.default_locale !== "string"
  )
    throw new Error("Invalid directory result");
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    defaultLocale: row.default_locale,
  };
}
