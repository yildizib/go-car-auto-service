import { Pool } from "pg";
import {
  MAX_MEDIA_BYTES,
  MediaCatalog,
  MediaRecord,
  MediaType,
} from "../../../src/ports/media/media-storage";
import { hasPermission } from "../permissions/permission-repository";
import { TenantContext, withTenantTransaction } from "../tenant-transaction";

import {
  keyPattern,
  lockSql,
} from "../../../src/adapters/persistence/media/media-lock";

/** The context is assembled by trusted authentication, never from request JSON. */
export class PostgresMediaCatalog implements MediaCatalog {
  constructor(
    private readonly tenantPool: Pool,
    private readonly context: TenantContext,
  ) {}

  async createWithFile(
    record: Omit<MediaRecord, "id">,
    writeFile: () => Promise<void>,
  ): Promise<
    | { outcome: "committed"; id: string }
    | { outcome: "rolledBack" }
    | { outcome: "unknown" }
  > {
    if (
      record.tenantId !== this.context.tenantId ||
      !this.context.write ||
      !keyPattern.test(record.storageKey)
    )
      return { outcome: "rolledBack" };
    let callbackFailed = false;
    let callbackError: unknown;
    try {
      const id = await withTenantTransaction(
        this.tenantPool,
        {
          ...this.context,
          write: { ...this.context.write, action: "media.add" },
        },
        async (client) => {
          try {
            const isolation = await client.query(
              "SELECT current_setting('transaction_isolation') AS level",
            );
            if (isolation.rows[0]?.level !== "read committed")
              throw new Error("Media writes require read committed isolation");
            await client.query(
              "SELECT pg_advisory_xact_lock(hashtextextended('go-electric-admin:' || $1::text, 0))",
              [record.tenantId],
            );
            if (
              !(await hasPermission(
                client,
                "media.add",
                this.context.write!.locationId,
              ))
            )
              throw new Error("Media access denied");
            await client.query(lockSql, [record.storageKey]);
            await writeFile();
            const result = await client.query(
              `INSERT INTO media_asset (tenant_id,storage_key,mime_type,size_bytes,sha256,status,created_at,created_by)
               VALUES ($1,$2,$3,$4,$5,'active',current_setting('app.event_time')::timestamptz,current_setting('app.actor_id')::bigint)
               RETURNING id::text AS id`,
              [
                record.tenantId,
                record.storageKey,
                record.mimeType,
                record.sizeBytes,
                record.sha256,
              ],
            );
            if (!result.rows[0]?.id)
              throw new Error("Media metadata unavailable");
            return result.rows[0].id as string;
          } catch (error) {
            callbackFailed = true;
            callbackError = error;
            throw error;
          }
        },
      );
      return { outcome: "committed", id };
    } catch (error) {
      // withTenantTransaction rethrows the original callback error only after
      // ROLLBACK succeeds. COMMIT/rollback/network failures stay ambiguous.
      return callbackFailed && Object.is(error, callbackError)
        ? { outcome: "rolledBack" }
        : { outcome: "unknown" };
    }
  }

  async findById(tenantId: string, id: string): Promise<MediaRecord | null> {
    if (tenantId !== this.context.tenantId) return null;
    return withTenantTransaction(
      this.tenantPool,
      {
        tenantId: this.context.tenantId,
        actorId: this.context.actorId,
        requestId: this.context.requestId,
      },
      async (client) => {
        const result = await client.query(
          `SELECT id::text,tenant_id::text,storage_key,mime_type,size_bytes::text,sha256
           FROM media_asset WHERE tenant_id=$1 AND id=$2 AND status='active'`,
          [tenantId, id],
        );
        const row = result.rows[0];
        if (!row) return null;
        const size = Number(row.size_bytes);
        if (
          !keyPattern.test(row.storage_key) ||
          !["image/png", "image/jpeg"].includes(row.mime_type) ||
          !Number.isSafeInteger(size) ||
          size < 1 ||
          size > MAX_MEDIA_BYTES ||
          !/^[a-f0-9]{64}$/.test(row.sha256)
        )
          throw new Error("Invalid media metadata");
        return {
          id: row.id as string,
          tenantId: row.tenant_id as string,
          storageKey: row.storage_key as string,
          mimeType: row.mime_type as MediaType,
          sizeBytes: size,
          sha256: row.sha256 as string,
        };
      },
    );
  }
}
