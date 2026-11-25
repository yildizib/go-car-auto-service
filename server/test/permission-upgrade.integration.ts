import "reflect-metadata";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { DataSource } from "typeorm";
import {
  DEFAULT_ROLE_GRANTS,
  PERMISSION_KEYS,
} from "../src/domain/permissions/catalog";

it("upgrades existing protected administrators and audits the backfill", async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL required");
  const schema = `ge009_upgrade_${process.pid}_${Date.now()}`;
  const db = new DataSource({ type: "postgres", url });
  await db.initialize();
  const q = db.createQueryRunner();
  await q.connect();
  try {
    await q.query(`CREATE SCHEMA ${schema}`);
    await q.query(`SET search_path TO ${schema}`);
    const run = (source: string, target?: string) =>
      execFileSync(
        process.execPath,
        ["node_modules/typeorm/cli.js", "migration:run", "-d", source],
        {
          env: {
            ...process.env,
            DATABASE_URL: url,
            PGOPTIONS: `-c search_path=${schema}`,
            ...(target ? { TEST_MIGRATION_TARGET: target } : {}),
          },
          stdio: "pipe",
        },
      );
    run("test/historical-data-source.cjs", "1800000000006");
    const actor = (
      await q.query("SELECT id FROM actor WHERE system_key='system'")
    )[0].id;
    await q.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.request_id',$2,false),set_config('app.event_time',$3,false),set_config('app.action','fixture',false)",
      [actor, randomUUID(), new Date().toISOString()],
    );
    const tenant = (
      await q.query(
        "INSERT INTO tenant(name,status,default_locale,created_at,created_by) VALUES ('existing','active','en',now(),$1) RETURNING id",
        [actor],
      )
    )[0].id;
    await q.query("SELECT set_config('app.tenant_id',$1,false)", [tenant]);
    const user = (
      await q.query(
        "INSERT INTO app_user(login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ('existing','hash',false,'active',now(),$1) RETURNING id",
        [actor],
      )
    )[0].id;
    const membership = (
      await q.query(
        "INSERT INTO tenant_membership(tenant_id,user_id,display_name,status,created_at,created_by) VALUES ($1,$2,'existing','active',now(),$3) RETURNING id",
        [tenant, user, actor],
      )
    )[0].id;
    const role = (
      await q.query(
        "INSERT INTO tenant_role(tenant_id,name,protected_admin,status,created_at,created_by) VALUES ($1,'admin',true,'active',now(),$2) RETURNING id",
        [tenant, actor],
      )
    )[0].id;
    await q.query(
      "INSERT INTO membership_role(tenant_id,membership_id,role_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
      [tenant, membership, role, actor],
    );
    await q.query(
      "INSERT INTO permission_definition(permission_key,description,created_at,created_by) VALUES ('customer.read','customer.read',now(),$1)",
      [actor],
    );
    const customized = (
      await q.query(
        "INSERT INTO tenant_role(tenant_id,name,protected_admin,status,created_at,created_by) VALUES ($1,'Reception',false,'active',now(),$2) RETURNING id",
        [tenant, actor],
      )
    )[0].id;
    await q.query(
      "INSERT INTO role_permission(tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,'customer.read',now(),$3)",
      [tenant, customized, actor],
    );
    run("dist/adapters/persistence/data-source.js");
    expect(
      (
        await q.query(
          "SELECT permission_key FROM role_permission WHERE tenant_id=$1 AND role_id=$2 AND deleted_at IS NULL",
          [tenant, customized],
        )
      ).map((r: { permission_key: string }) => r.permission_key),
    ).toEqual(["customer.read"]);
    for (const name of ["Technician", "Chief"] as const) {
      const grants = await q.query(
        "SELECT rp.permission_key FROM tenant_role r JOIN role_permission rp ON rp.tenant_id=r.tenant_id AND rp.role_id=r.id WHERE r.tenant_id=$1 AND r.name=$2 AND rp.deleted_at IS NULL ORDER BY rp.permission_key",
        [tenant, name],
      );
      expect(
        grants.map((r: { permission_key: string }) => r.permission_key),
      ).toEqual([...DEFAULT_ROLE_GRANTS[name]].sort());
    }
    expect(
      (
        await q.query(
          "SELECT count(*)::int AS n FROM audit_event WHERE tenant_id=$1 AND subject_type='tenant_role' AND action='permission.catalog.backfill'",
          [tenant],
        )
      )[0].n,
    ).toBe(2);
    expect(
      (
        await q.query(
          "SELECT count(*)::int AS n FROM role_permission WHERE tenant_id=$1 AND role_id=$2 AND deleted_at IS NULL",
          [tenant, role],
        )
      )[0].n,
    ).toBe(PERMISSION_KEYS.length);
    expect(
      (
        await q.query(
          "SELECT count(*)::int AS n FROM audit_event WHERE tenant_id=$1 AND subject_type='role_permission' AND action='permission.catalog.backfill' AND after_data->>'role_id'=$2",
          [tenant, role],
        )
      )[0].n,
    ).toBe(PERMISSION_KEYS.length);
  } finally {
    await q.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await q.release();
    await db.destroy();
  }
}, 30000);
