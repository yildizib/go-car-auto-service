import { Pool, PoolClient } from "pg";
import { MediaReconciliationCatalog } from "../../../ports/media/media-storage";
import { keyPattern, lockSql } from "./media-lock";

/** A worker receives only its own restricted pool, never a tenant context. */
export class PostgresMediaWorker implements MediaReconciliationCatalog {
  constructor(private readonly workerPool: Pool) {}

  async withKeyLock<T>(
    key: string,
    work: (isReferenced: () => Promise<boolean>) => Promise<T>,
  ): Promise<T> {
    if (!keyPattern.test(key)) throw new Error("Invalid media key");
    const client: PoolClient = await this.workerPool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      const role = await client.query(`SELECT r.rolsuper, r.rolbypassrls,
        EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname=current_schema() AND c.relkind IN ('r','p','v','m') AND (
            pg_has_role(current_user,c.relowner,'USAGE') OR
            has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          )) AS unsafe_table,
        has_schema_privilege(current_user,current_schema(),'CREATE') AS schema_create,
        EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid OR m.roleid=r.oid) AS role_membership
        FROM pg_roles r WHERE r.rolname=current_user`);
      if (
        !role.rows[0] ||
        role.rows[0].rolsuper ||
        role.rows[0].rolbypassrls ||
        role.rows[0].unsafe_table ||
        role.rows[0].schema_create ||
        role.rows[0].role_membership
      )
        throw new Error("Unsafe reconciliation role");
      await client.query(lockSql, [key]);
      const value = await work(async () => {
        const result = await client.query(
          "SELECT media_key_is_referenced($1::text) AS referenced",
          [key],
        );
        if (typeof result.rows[0]?.referenced !== "boolean")
          throw new Error("Media reference check unavailable");
        return result.rows[0].referenced as boolean;
      });
      await client.query("COMMIT");
      return value;
    } catch {
      await client.query("ROLLBACK").catch(() => undefined);
      throw new Error("Media reconciliation unavailable");
    } finally {
      client.release(true);
    }
  }
}
