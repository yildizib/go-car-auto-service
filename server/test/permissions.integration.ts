import "reflect-metadata";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { DataSource, QueryRunner } from "typeorm";
import { Pool } from "pg";
import { withTenantTransaction } from "../src/adapters/persistence/tenant-transaction";
import {
  hasPermission,
  setGrant,
} from "../src/adapters/persistence/permissions/permission-repository";
import {
  DEFAULT_ROLE_GRANTS,
  PERMISSION_KEYS,
} from "../src/domain/permissions/catalog";

describe("permission catalog and protected administrator on PostgreSQL", () => {
  let db: DataSource;
  let q: QueryRunner;
  let tenant: string;
  let role: string;
  let first: string;
  let second: string;
  let actor: string;
  let userActor: string;
  let location: string;
  let pool: Pool;
  const schema = `ge009_${process.pid}_${Date.now()}`;
  const appRole = `ge009_role_${process.pid}_${Date.now()}`;
  let roleCreated = false;
  jest.setTimeout(30000);
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url) throw new Error("TEST_DATABASE_URL required");
    db = new DataSource({ type: "postgres", url });
    await db.initialize();
    q = db.createQueryRunner();
    await q.connect();
    await q.query(`CREATE SCHEMA ${schema}`);
    await q.query(`SET search_path TO ${schema}`);
    execFileSync(
      process.execPath,
      [
        "node_modules/typeorm/cli.js",
        "migration:run",
        "-d",
        "dist/adapters/persistence/data-source.js",
      ],
      {
        env: {
          ...process.env,
          DATABASE_URL: url,
          PGOPTIONS: `-c search_path=${schema}`,
        },
        stdio: "pipe",
      },
    );
    actor = (await q.query("SELECT id FROM actor WHERE system_key='system'"))[0]
      .id;
    await q.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.request_id',$2,false),set_config('app.event_time',$3,false),set_config('app.action','test',false)",
      [actor, randomUUID(), new Date().toISOString()],
    );
    await q.startTransaction();
    tenant = (
      await q.query(
        "INSERT INTO tenant(name,status,default_locale,created_at,created_by) VALUES ('A','active','en',now(),$1) RETURNING id",
        [actor],
      )
    )[0].id;
    await q.query("SELECT set_config('app.tenant_id',$1,false)", [tenant]);
    const users = await q.query(
      "INSERT INTO app_user(login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ('u1','x',false,'active',now(),$1),('u2','x',false,'active',now(),$1) RETURNING id",
      [actor],
    );
    const memberships = await q.query(
      "INSERT INTO tenant_membership(tenant_id,user_id,display_name,status,created_at,created_by) VALUES ($1,$2,'one','active',now(),$4),($1,$3,'two','active',now(),$4) RETURNING id",
      [tenant, users[0].id, users[1].id, actor],
    );
    [first, second] = memberships.map((r: { id: string }) => r.id);
    for (const [name, keys] of Object.entries(DEFAULT_ROLE_GRANTS)) {
      const r = (
        await q.query(
          "INSERT INTO tenant_role(tenant_id,name,protected_admin,status,created_at,created_by) VALUES ($1,$2,$3,'active',now(),$4) RETURNING id",
          [tenant, name, name === "Tenant Admin", actor],
        )
      )[0].id;
      if (name === "Tenant Admin") role = r;
      for (const key of keys)
        await q.query(
          "INSERT INTO role_permission(tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
          [tenant, r, key, actor],
        );
    }
    await q.query(
      "INSERT INTO membership_role(tenant_id,membership_id,role_id,created_at,created_by) VALUES ($1,$2,$4,now(),$5),($1,$3,$4,now(),$5)",
      [tenant, first, second, role, actor],
    );
    await q.commitTransaction();
    userActor = (
      await q.query(
        "INSERT INTO actor(kind,app_user_id,created_at) VALUES ('tenant_user',$1,now()) RETURNING id",
        [users[0].id],
      )
    )[0].id;
    location = (
      await q.query(
        "INSERT INTO location(tenant_id,name,status,created_at,created_by) VALUES ($1,'A','active',now(),$2) RETURNING id",
        [tenant, actor],
      )
    )[0].id;
    await q.query(
      "INSERT INTO membership_location(tenant_id,membership_id,location_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
      [tenant, first, location, actor],
    );
    execFileSync(
      process.execPath,
      ["dist/adapters/persistence/provision-tenant-role.js"],
      {
        env: {
          ...process.env,
          DATABASE_URL: url,
          TENANT_DB_ROLE: appRole,
          TENANT_DB_PASSWORD: "TestOnlyPassword1234",
          PGOPTIONS: `-c search_path=${schema}`,
        },
        stdio: "pipe",
      },
    );
    roleCreated = true;
    const credentials = new URL(url);
    credentials.username = appRole;
    credentials.password = "TestOnlyPassword1234";
    pool = new Pool({
      connectionString: credentials.toString(),
      options: `-c search_path=${schema}`,
    });
  });
  beforeEach(async () => {
    await q.query(
      "SELECT set_config('app.tenant_id',$1,false),set_config('app.actor_id',$2,false),set_config('app.request_id',$3,false),set_config('app.event_time',$4,false),set_config('app.action','test',false)",
      [tenant, actor, randomUUID(), new Date().toISOString()],
    );
  });
  afterAll(async () => {
    if (pool) await pool.end();
    if (q) {
      if (roleCreated) await q.query(`DROP OWNED BY ${appRole}`);
      await q.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      if (roleCreated) await q.query(`DROP ROLE ${appRole}`);
      await q.release();
    }
    if (db?.isInitialized) await db.destroy();
  });
  it("requires initial protected admin and rejects stale isolation", async () => {
    await expect(
      q.query(
        "INSERT INTO tenant(name,status,default_locale,created_at,created_by) VALUES ('unprotected','active','en',now(),$1)",
        [actor],
      ),
    ).rejects.toThrow();
    const runner = db.createQueryRunner();
    await runner.connect();
    try {
      await runner.query(`SET search_path TO ${schema}`);
      await runner.startTransaction("REPEATABLE READ");
      await expect(
        runner.query(
          "UPDATE tenant_membership SET display_name='changed' WHERE id=$1",
          [first],
        ),
      ).rejects.toThrow("read committed");
      await runner.rollbackTransaction();
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  });
  it("rejects bootstrap with an inactive or deleted protected role", async () => {
    for (const variant of ["inactive", "deleted"]) {
      await q.startTransaction();
      try {
        const t = (
          await q.query(
            "INSERT INTO tenant(name,status,default_locale,created_at,created_by) VALUES ($1,'active','en',now(),$2) RETURNING id",
            [variant, actor],
          )
        )[0].id;
        await q.query("SELECT set_config('app.tenant_id',$1,true)", [t]);
        const user = (
          await q.query(
            "INSERT INTO app_user(login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ($1,'x',false,'active',now(),$2) RETURNING id",
            [variant, actor],
          )
        )[0].id;
        const membership = (
          await q.query(
            "INSERT INTO tenant_membership(tenant_id,user_id,display_name,status,created_at,created_by) VALUES ($1,$2,'test','active',now(),$3) RETURNING id",
            [t, user, actor],
          )
        )[0].id;
        const protectedRole = (
          await q.query(
            "INSERT INTO tenant_role(tenant_id,name,protected_admin,status,created_at,created_by,deleted_at,deleted_by) VALUES ($1,'admin',true,$2,now(),$3,CASE WHEN $2='active' THEN now() END,CASE WHEN $2='active' THEN $3::bigint END) RETURNING id",
            [t, variant === "inactive" ? "inactive" : "active", actor],
          )
        )[0].id;
        for (const key of PERMISSION_KEYS)
          await q.query(
            "INSERT INTO role_permission(tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
            [t, protectedRole, key, actor],
          );
        await q.query(
          "INSERT INTO membership_role(tenant_id,membership_id,role_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
          [t, membership, protectedRole, actor],
        );
        await expect(q.commitTransaction()).rejects.toThrow(
          "protected administrator role",
        );
      } finally {
        if (q.isTransactionActive) await q.rollbackTransaction();
      }
    }
  });
  it("seeds exact catalog and isolates global identity from the predicate caller", async () => {
    expect(
      (await q.query("SELECT count(*)::int AS n FROM permission_definition"))[0]
        .n,
    ).toBe(PERMISSION_KEYS.length);
    expect(
      (
        await q.query(
          "SELECT count(*)::int AS n FROM audit_event WHERE subject_type='permission_definition' AND action='permission.catalog.seed'",
        )
      )[0].n,
    ).toBe(PERMISSION_KEYS.length);
    await q.query(`SET ROLE ${appRole}`);
    try {
      await q.query(
        "SELECT set_config('app.tenant_id',$1,false),set_config('app.actor_id',$2,false),set_config('app.request_id','00000000-0000-4000-8000-000000000001',false)",
        [tenant, userActor],
      );
      expect(
        (
          await q.query(
            "SELECT tenant_has_permission('role.manage',NULL) AS ok",
          )
        )[0].ok,
      ).toBe(true);
      expect(
        (
          await q.query(
            "SELECT tenant_has_permission('platform.manage',NULL) AS ok",
          )
        )[0].ok,
      ).toBe(false);
      await expect(q.query("SELECT * FROM actor")).rejects.toThrow();
      await expect(q.query("SELECT * FROM app_user")).rejects.toThrow();
      await expect(q.query("SELECT * FROM platform_admin")).rejects.toThrow();
    } finally {
      await q.query("RESET ROLE");
      await q.query("RESET ALL");
      await q.query(`SET search_path TO ${schema}`);
    }
  });
  it("keeps default role grants exact and denies cross-tenant contexts and grants", async () => {
    for (const [name, keys] of Object.entries(DEFAULT_ROLE_GRANTS)) {
      const grants = await q.query(
        "SELECT rp.permission_key FROM tenant_role r JOIN role_permission rp ON rp.tenant_id=r.tenant_id AND rp.role_id=r.id WHERE r.tenant_id=$1 AND r.name=$2 AND rp.deleted_at IS NULL ORDER BY rp.permission_key",
        [tenant, name],
      );
      expect(
        grants.map((row: { permission_key: string }) => row.permission_key),
      ).toEqual([...keys].sort());
    }
    await q.startTransaction();
    const other = (
      await q.query(
        "INSERT INTO tenant(name,status,default_locale,created_at,created_by) VALUES ('B','active','en',now(),$1) RETURNING id",
        [actor],
      )
    )[0].id;
    await q.query("SELECT set_config('app.tenant_id',$1,false)", [other]);
    const user = (
      await q.query(
        "INSERT INTO app_user(login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ('foreign','x',false,'active',now(),$1) RETURNING id",
        [actor],
      )
    )[0].id;
    const foreignActor = (
      await q.query(
        "INSERT INTO actor(kind,app_user_id,created_at) VALUES ('tenant_user',$1,now()) RETURNING id",
        [user],
      )
    )[0].id;
    const member = (
      await q.query(
        "INSERT INTO tenant_membership(tenant_id,user_id,display_name,status,created_at,created_by) VALUES ($1,$2,'foreign','active',now(),$3) RETURNING id",
        [other, user, actor],
      )
    )[0].id;
    const foreignRole = (
      await q.query(
        "INSERT INTO tenant_role(tenant_id,name,protected_admin,status,created_at,created_by) VALUES ($1,'admin',true,'active',now(),$2) RETURNING id",
        [other, actor],
      )
    )[0].id;
    for (const key of PERMISSION_KEYS)
      await q.query(
        "INSERT INTO role_permission(tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [other, foreignRole, key, actor],
      );
    await q.query(
      "INSERT INTO membership_role(tenant_id,membership_id,role_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
      [other, member, foreignRole, actor],
    );
    await q.commitTransaction();
    await q.query("SELECT set_config('app.tenant_id',$1,false)", [tenant]);
    await expect(
      withTenantTransaction(
        pool,
        { tenantId: other, actorId: userActor, requestId: randomUUID() },
        async () => true,
      ),
    ).rejects.toThrow("Tenant membership required");
    await expect(
      withTenantTransaction(
        pool,
        { tenantId: tenant, actorId: foreignActor, requestId: randomUUID() },
        async () => true,
      ),
    ).rejects.toThrow("Tenant membership required");
    await expect(
      withTenantTransaction(
        pool,
        {
          tenantId: tenant,
          actorId: userActor,
          requestId: randomUUID(),
          write: { action: "grant", locationId: location },
        },
        (c) =>
          setGrant(c, "rolePermission", foreignRole, "customer.read", true),
      ),
    ).rejects.toThrow();
  });
  it("authorizes customized grants and immediate stable-ID revoke/regrant under the tenant role", async () => {
    const user = (
      await q.query(
        "INSERT INTO app_user(login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ('custom','x',false,'active',now(),$1) RETURNING id",
        [actor],
      )
    )[0].id;
    const customActor = (
      await q.query(
        "INSERT INTO actor(kind,app_user_id,created_at) VALUES ('tenant_user',$1,now()) RETURNING id",
        [user],
      )
    )[0].id;
    const member = (
      await q.query(
        "INSERT INTO tenant_membership(tenant_id,user_id,display_name,status,created_at,created_by) VALUES ($1,$2,'custom','active',now(),$3) RETURNING id",
        [tenant, user, actor],
      )
    )[0].id;
    const customRole = (
      await q.query(
        "INSERT INTO tenant_role(tenant_id,name,status,created_at,created_by) VALUES ($1,'custom','active',now(),$2) RETURNING id",
        [tenant, actor],
      )
    )[0].id;
    const write = (action: string) => ({
      tenantId: tenant,
      actorId: userActor,
      requestId: randomUUID(),
      write: { action, locationId: location },
    });
    const read = {
      tenantId: tenant,
      actorId: customActor,
      requestId: randomUUID(),
    };
    await withTenantTransaction(pool, write("generic"), (c) =>
      setGrant(c, "membershipLocation", member, location, true),
    );
    await withTenantTransaction(pool, write("generic"), (c) =>
      setGrant(c, "membershipRole", member, customRole, true),
    );
    const id = await withTenantTransaction(pool, write("generic"), (c) =>
      setGrant(c, "rolePermission", customRole, "customer.read", true),
    );
    expect(
      await withTenantTransaction(pool, read, (c) =>
        hasPermission(c, "customer.read", location),
      ),
    ).toBe(true);
    expect(
      await withTenantTransaction(pool, read, (c) =>
        hasPermission(c, "role.manage", location),
      ),
    ).toBe(false);
    expect(
      await withTenantTransaction(pool, read, (c) =>
        hasPermission(c, "customer.read", "999999"),
      ),
    ).toBe(false);
    expect(
      await withTenantTransaction(pool, write("generic"), (c) =>
        setGrant(c, "rolePermission", customRole, "customer.read", false),
      ),
    ).toBe(id);
    expect(
      await withTenantTransaction(pool, read, (c) =>
        hasPermission(c, "customer.read", location),
      ),
    ).toBe(false);
    expect(
      await withTenantTransaction(pool, write("generic"), (c) =>
        setGrant(c, "rolePermission", customRole, "customer.read", true),
      ),
    ).toBe(id);
    expect(
      await withTenantTransaction(pool, read, (c) =>
        hasPermission(c, "customer.read", location),
      ),
    ).toBe(true);
    expect(
      (
        await q.query(
          "SELECT count(*)::int AS n FROM audit_event WHERE subject_type='role_permission' AND subject_id=$1",
          [id],
        )
      )[0].n,
    ).toBe(3);
    expect(
      (
        await q.query(
          "SELECT action FROM audit_event WHERE subject_type='role_permission' AND subject_id=$1 ORDER BY id",
          [id],
        )
      ).map((row: { action: string }) => row.action),
    ).toEqual(["grant.assign", "grant.revoke", "grant.regrant"]);
    await q.query(
      "UPDATE tenant_membership SET status='inactive',updated_at=now(),updated_by=$1 WHERE id=$2",
      [actor, member],
    );
    await expect(
      withTenantTransaction(pool, read, (c) =>
        hasPermission(c, "customer.read", location),
      ),
    ).rejects.toThrow("Tenant membership required");
    await q.query(
      "UPDATE tenant_membership SET status='active',updated_at=now(),updated_by=$1 WHERE id=$2",
      [actor, member],
    );
    await q.query(
      "UPDATE membership_location SET deleted_at=now(),deleted_by=$1,updated_at=now(),updated_by=$1 WHERE membership_id=$2",
      [actor, member],
    );
    expect(
      await withTenantTransaction(pool, read, (c) =>
        hasPermission(c, "customer.read", location),
      ),
    ).toBe(false);
    await expect(pool.query("SELECT * FROM app_user")).rejects.toThrow();
    await expect(pool.query("SELECT * FROM actor")).rejects.toThrow();
  });
  it("rejects stripping protected rights and removing the final admin", async () => {
    await expect(
      q.query(
        "UPDATE role_permission SET deleted_at=now(),deleted_by=$1 WHERE tenant_id=$2 AND role_id=$3 AND permission_key='role.manage'",
        [actor, tenant, role],
      ),
    ).rejects.toThrow();
    await expect(
      q.query("DELETE FROM tenant_role WHERE id=$1", [role]),
    ).rejects.toThrow();
    await q.query(
      "UPDATE membership_role SET deleted_at=now(),deleted_by=$1 WHERE tenant_id=$2 AND membership_id=$3 AND role_id=$4",
      [actor, tenant, first, role],
    );
    await expect(
      q.query(
        "UPDATE membership_role SET deleted_at=now(),deleted_by=$1 WHERE tenant_id=$2 AND membership_id=$3 AND role_id=$4",
        [actor, tenant, second, role],
      ),
    ).rejects.toThrow();
  });
  it("serializes concurrent attempts to revoke the last two admins", async () => {
    await q.query(
      "UPDATE membership_role SET deleted_at=NULL,deleted_by=NULL WHERE tenant_id=$1 AND membership_id=$2 AND role_id=$3",
      [tenant, first, role],
    );
    const left = db.createQueryRunner();
    const right = db.createQueryRunner();
    await left.connect();
    await right.connect();
    try {
      await left.query(`SET search_path TO ${schema}`);
      await right.query(`SET search_path TO ${schema}`);
      for (const runner of [left, right])
        await runner.query(
          "SELECT set_config('app.tenant_id',$1,false),set_config('app.actor_id',$2,false),set_config('app.request_id',$3,false),set_config('app.event_time',$4,false),set_config('app.action','test',false)",
          [tenant, actor, randomUUID(), new Date().toISOString()],
        );
      await left.startTransaction();
      await right.startTransaction();
      await left.query(
        "UPDATE membership_role SET deleted_at=now(),deleted_by=$1 WHERE tenant_id=$2 AND membership_id=$3 AND role_id=$4",
        [actor, tenant, first, role],
      );
      const pending = right.query(
        "UPDATE membership_role SET deleted_at=now(),deleted_by=$1 WHERE tenant_id=$2 AND membership_id=$3 AND role_id=$4",
        [actor, tenant, second, role],
      );
      await left.commitTransaction();
      await pending;
      await expect(right.commitTransaction()).rejects.toThrow();
    } finally {
      if (left.isTransactionActive) await left.rollbackTransaction();
      if (right.isTransactionActive) await right.rollbackTransaction();
      await left.release();
      await right.release();
    }
  });
});
