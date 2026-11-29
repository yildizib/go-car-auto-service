import { MediaReconciliationCatalog } from "../../../ports/media/media-storage";
import { ScopedDataSource } from "../orm/runtime-sources";
import { isSourcePoisoned, poisonSource } from "../orm/source-health";
import { keyPattern, lockSql } from "./media-lock";

export class OrmMediaWorker implements MediaReconciliationCatalog {
  constructor(private readonly source: ScopedDataSource<"worker">) {}
  async withKeyLock<T>(
    key: string,
    work: (isReferenced: () => Promise<boolean>) => Promise<T>,
  ): Promise<T> {
    if (
      this.source.role !== "worker" ||
      !keyPattern.test(key) ||
      isSourcePoisoned(this.source.dataSource)
    )
      throw new Error("Media reconciliation unavailable");
    const runner = this.source.dataSource.createQueryRunner();
    let result!: T;
    let failed = false;
    let active = false;
    try {
      await runner.connect();
      if (isSourcePoisoned(this.source.dataSource))
        throw new Error("Worker source unavailable");
      await runner.query("DISCARD ALL");
      await runner.startTransaction("READ COMMITTED");
      const [role] =
        await runner.query(`SELECT r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolinherit,
        EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid OR m.roleid=r.oid) AS membership,
        EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname=current_schema() AND pg_has_role(current_user,n.nspowner,'USAGE')) AS schema_owner,
        has_schema_privilege(current_user,current_schema(),'CREATE') AS schema_create,
        EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relkind IN ('r','p','v','m') AND (pg_has_role(current_user,c.relowner,'USAGE') OR has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) AS table_access,
        EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relkind='S' AND has_sequence_privilege(current_user,c.oid,'USAGE,SELECT,UPDATE')) AS sequence_access,
        EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=current_schema() AND p.prosecdef AND p.prorettype <> 'pg_catalog.trigger'::regtype AND p.oid IS DISTINCT FROM to_regprocedure(format('%I.media_key_is_referenced(text)',current_schema())) AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS extra_function,
        has_function_privilege(current_user,to_regprocedure(format('%I.media_key_is_referenced(text)',current_schema())),'EXECUTE') AS reference_function
        FROM pg_roles r WHERE r.rolname=current_user`);
      if (
        !role ||
        role.rolsuper ||
        role.rolbypassrls ||
        role.rolcreaterole ||
        role.rolcreatedb ||
        role.rolinherit ||
        role.membership ||
        role.schema_owner ||
        role.schema_create ||
        role.table_access ||
        role.sequence_access ||
        role.extra_function ||
        !role.reference_function
      )
        throw new Error("Unsafe reconciliation role");
      await runner.query(lockSql, [key]);
      if (isSourcePoisoned(this.source.dataSource))
        throw new Error("Worker source unavailable");
      active = true;
      try {
        result = await work(async () => {
          if (
            !active ||
            !runner.isTransactionActive ||
            isSourcePoisoned(this.source.dataSource)
          )
            throw new Error("Worker transaction unavailable");
          const [row] = await runner.query(
            "SELECT media_key_is_referenced($1::text) AS referenced",
            [key],
          );
          if (isSourcePoisoned(this.source.dataSource))
            throw new Error("Worker source unavailable");
          if (typeof row?.referenced !== "boolean")
            throw new Error("Media reference check unavailable");
          return row.referenced;
        });
      } finally {
        active = false;
      }
      if (isSourcePoisoned(this.source.dataSource))
        throw new Error("Worker source unavailable");
      await runner.commitTransaction();
    } catch {
      failed = true;
      try {
        if (runner.isTransactionActive) await runner.rollbackTransaction();
      } catch {
        poisonSource(this.source.dataSource);
      }
    }
    try {
      await runner.query("DISCARD ALL");
    } catch {
      failed = true;
      poisonSource(this.source.dataSource);
    }
    try {
      await runner.release();
    } catch {
      failed = true;
      poisonSource(this.source.dataSource);
    }
    if (isSourcePoisoned(this.source.dataSource)) {
      try {
        await this.source.dataSource.destroy();
      } catch {
        /* remains poisoned */
      }
    }
    if (failed) throw new Error("Media reconciliation unavailable");
    return result;
  }
}
