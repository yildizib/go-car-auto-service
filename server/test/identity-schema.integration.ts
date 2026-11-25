import "reflect-metadata";
import { DataSource, QueryRunner } from "typeorm";
import { execFileSync } from "node:child_process";

const databaseUrl = process.env.TEST_DATABASE_URL;
describe("identity migration on PostgreSQL", () => {
  let db: DataSource;
  let q: QueryRunner;
  const schema = `ge003_${process.pid}_${Date.now()}`;
  const runMigration = (action: "run" | "revert") => {
    execFileSync(
      process.execPath,
      [
        "node_modules/typeorm/cli.js",
        `migration:${action}`,
        "-d",
        "test/historical-data-source.cjs",
      ],
      {
        env: {
          ...process.env,
          TEST_MIGRATION_TARGET: "1800000000000",
          DATABASE_URL: databaseUrl,
          PGOPTIONS: `-c search_path=${schema}`,
        },
        stdio: "pipe",
      },
    );
  };
  jest.setTimeout(30000);
  beforeAll(async () => {
    if (!databaseUrl)
      throw new Error(
        "TEST_DATABASE_URL is required for migration integration tests",
      );
    db = new DataSource({ type: "postgres", url: databaseUrl });
    await db.initialize();
    q = db.createQueryRunner();
    await q.connect();
    await q.query(`CREATE SCHEMA ${schema}`);
    await q.query(`SET search_path TO ${schema}`);
    runMigration("run");
  });
  afterAll(async () => {
    if (q) {
      await q.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await q.release();
    }
    if (db?.isInitialized) await db.destroy();
  });
  it("enforces tenant references, grant uniqueness and metadata", async () => {
    const actor = (
      await q.query("SELECT id FROM actor WHERE system_key = 'system'")
    )[0].id;
    const meta = [actor];
    const tenants = await q.query(
      "INSERT INTO tenant (name,status,default_locale,created_at,created_by) VALUES ('A','active','en',now(),$1),('B','active','en',now(),$1) RETURNING id",
      meta,
    );
    const [a, b] = tenants.map((row: { id: string }) => row.id);
    const users = await q.query(
      "INSERT INTO app_user (login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ('one','hash',false,'active',now(),$1),('two','hash',false,'active',now(),$1) RETURNING id",
      meta,
    );
    const locations = await q.query(
      "INSERT INTO location (tenant_id,name,status,created_at,created_by) VALUES ($1,'A','active',now(),$3),($2,'B','active',now(),$3) RETURNING id",
      [a, b, actor],
    );
    const members = await q.query(
      "INSERT INTO tenant_membership (tenant_id,user_id,display_name,status,created_at,created_by) VALUES ($1,$3,'A','active',now(),$5),($2,$4,'B','active',now(),$5) RETURNING id",
      [a, b, users[0].id, users[1].id, actor],
    );
    const roles = await q.query(
      "INSERT INTO tenant_role (tenant_id,name,status,created_at,created_by) VALUES ($1,'A','active',now(),$3),($2,'B','active',now(),$3) RETURNING id",
      [a, b, actor],
    );
    expect(typeof actor).toBe("string");
    expect(
      (
        await q.query(
          "SELECT pg_typeof(id)::text AS type FROM actor WHERE id=$1",
          [actor],
        )
      )[0].type,
    ).toBe("bigint");
    const otherActor = (
      await q.query(
        "INSERT INTO actor (kind,app_user_id,created_at) VALUES ('tenant_user',$1,now()) RETURNING id",
        [users[0].id],
      )
    )[0].id;
    await expect(
      q.query("UPDATE actor SET system_key='changed' WHERE id=$1", [actor]),
    ).rejects.toThrow();
    await expect(
      q.query("DELETE FROM actor WHERE id=$1", [otherActor]),
    ).rejects.toThrow();
    await q.query(
      "INSERT INTO tenant_role (tenant_id,name,protected_admin,status,created_at,created_by) VALUES ($1,'admin',true,'active',now(),$2)",
      [a, actor],
    );
    await expect(
      q.query(
        "INSERT INTO tenant_role (tenant_id,name,protected_admin,status,created_at,created_by) VALUES ($1,'another admin',true,'active',now(),$2)",
        [a, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO tenant_role (tenant_id,name,status,created_at,created_by) VALUES ($1,'A','active',now(),$2)",
        [a, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query("UPDATE tenant SET created_by=$1 WHERE id=$2", [otherActor, a]),
    ).rejects.toThrow();
    await expect(
      q.query("UPDATE tenant SET updated_by=$1 WHERE id=$2", [actor, a]),
    ).rejects.toThrow();
    await expect(
      q.query(
        "UPDATE tenant_role SET deleted_at=now() WHERE tenant_id=$1 AND name='A'",
        [a],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "UPDATE tenant_role SET deleted_by=$1 WHERE tenant_id=$2 AND name='A'",
        [actor, a],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO membership_location (tenant_id,membership_id,location_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [a, members[1].id, locations[0].id, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO membership_role (tenant_id,membership_id,role_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [a, members[1].id, roles[0].id, actor],
      ),
    ).rejects.toThrow();
    await q.query(
      "INSERT INTO permission_definition (permission_key,description,created_at,created_by) VALUES ('sample','test',now(),$1)",
      meta,
    );
    await expect(
      q.query(
        "UPDATE permission_definition SET description='changed' WHERE permission_key='sample'",
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "DELETE FROM permission_definition WHERE permission_key='sample'",
      ),
    ).rejects.toThrow();
    await q.query(
      "INSERT INTO membership_location (tenant_id,membership_id,location_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
      [a, members[0].id, locations[0].id, actor],
    );
    await expect(
      q.query(
        "INSERT INTO membership_location (tenant_id,membership_id,location_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [a, members[0].id, locations[1].id, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO membership_role (tenant_id,membership_id,role_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [a, members[0].id, roles[1].id, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,'sample',now(),$3)",
        [a, roles[1].id, actor],
      ),
    ).rejects.toThrow();
    await q.query(
      "INSERT INTO membership_role (tenant_id,membership_id,role_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
      [a, members[0].id, roles[0].id, actor],
    );
    await q.query(
      "INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,'sample',now(),$3)",
      [a, roles[0].id, actor],
    );
    await q.query(
      "UPDATE membership_role SET deleted_at=now(),deleted_by=$1,updated_at=now(),updated_by=$1",
      meta,
    );
    await q.query(
      "UPDATE role_permission SET deleted_at=now(),deleted_by=$1,updated_at=now(),updated_by=$1",
      meta,
    );
    await expect(
      q.query(
        "INSERT INTO membership_role (tenant_id,membership_id,role_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [a, members[0].id, roles[0].id, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,'sample',now(),$3)",
        [a, roles[0].id, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO app_user (login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ('one','hash',false,'active',now(),$1)",
        meta,
      ),
    ).rejects.toThrow();
    await q.query(
      "UPDATE membership_location SET deleted_at=now(),deleted_by=$1,updated_at=now(),updated_by=$1",
      meta,
    );
    await expect(
      q.query(
        "INSERT INTO membership_location (tenant_id,membership_id,location_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
        [a, members[0].id, locations[0].id, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query("UPDATE tenant SET updated_at=now() WHERE id=$1", [a]),
    ).rejects.toThrow();
    await expect(
      q.query(
        "UPDATE tenant SET created_at=now() + interval '1 day' WHERE id=$1",
        [a],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO actor (kind,system_key,created_at) VALUES ('system','system',now())",
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO actor (kind,created_at) VALUES ('tenant_user',now())",
      ),
    ).rejects.toThrow();
  });
  it("rolls back and reapplies cleanly", async () => {
    const applied = (
      await q.query("SELECT count(*)::int AS n FROM migrations")
    )[0].n as number;
    for (let i = 0; i < applied; i++) runMigration("revert");
    expect(
      (await q.query("SELECT to_regclass('actor') AS name"))[0].name,
    ).toBeNull();
    runMigration("run");
    runMigration("run");
    expect(
      (await q.query("SELECT count(*)::int AS n FROM migrations"))[0].n,
    ).toBe(applied);
    expect((await q.query("SELECT count(*)::int AS n FROM actor"))[0].n).toBe(
      1,
    );
  });
});
