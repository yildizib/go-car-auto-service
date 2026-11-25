import "reflect-metadata";
import { execFileSync } from "node:child_process";
import { DataSource, QueryRunner } from "typeorm";

describe("audit migration on PostgreSQL", () => {
  let db: DataSource;
  let q: QueryRunner;
  const schema = `ge007_${process.pid}_${Date.now()}`;
  const role = `ge007_role_${process.pid}_${Date.now()}`;
  let roleCreated = false;
  const migrate = (action: "run" | "revert") =>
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
          TEST_MIGRATION_TARGET: "1800000000004",
          DATABASE_URL: process.env.TEST_DATABASE_URL,
          PGOPTIONS: `-c search_path=${schema}`,
        },
        stdio: "pipe",
      },
    );
  jest.setTimeout(30000);
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url)
      throw new Error(
        "TEST_DATABASE_URL is required for migration integration tests",
      );
    db = new DataSource({ type: "postgres", url });
    await db.initialize();
    q = db.createQueryRunner();
    await q.connect();
    await q.query(`CREATE SCHEMA ${schema}`);
    await q.query(`SET search_path TO ${schema}`);
    migrate("run");
    await q.query(`CREATE ROLE ${role} NOLOGIN`);
    roleCreated = true;
    await q.query(`GRANT USAGE ON SCHEMA ${schema} TO ${role}`);
    await q.query(`GRANT SELECT, INSERT ON audit_event TO ${role}`);
  });
  afterAll(async () => {
    if (q) {
      if (roleCreated) await q.query(`DROP OWNED BY ${role}`);
      await q.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      if (roleCreated) await q.query(`DROP ROLE ${role}`);
      await q.release();
    }
    if (db?.isInitialized) await db.destroy();
  });
  it("preserves tenant boundaries and immutable event history", async () => {
    const actor = (
      await q.query("SELECT id FROM actor WHERE system_key='system'")
    )[0].id;
    const tenants = await q.query(
      "INSERT INTO tenant (name,status,default_locale,created_at,created_by) VALUES ('A','active','en',now(),$1),('B','active','en',now(),$1) RETURNING id",
      [actor],
    );
    const [a, b] = tenants.map((r: { id: string }) => r.id);
    const locations = await q.query(
      "INSERT INTO location (tenant_id,name,status,created_at,created_by) VALUES ($1,'A','active',now(),$3),($2,'B','active',now(),$3) RETURNING id",
      [a, b, actor],
    );
    const admin = (
      await q.query(
        "INSERT INTO platform_admin (login_name,password_hash,status,created_at,created_by) VALUES ('p','hash','active',now(),$1) RETURNING id",
        [actor],
      )
    )[0].id;
    const support = (
      await q.query(
        "INSERT INTO support_session (tenant_id,platform_admin_id,reason,expires_at,created_at,created_by) VALUES ($1,$2,'support',now()+interval '1 hour',now(),$3) RETURNING id",
        [b, admin, actor],
      )
    )[0].id;
    const insert = async (
      tenant: string | null,
      location: string | null,
      session: string | null,
    ) =>
      q.query(
        "INSERT INTO audit_event (tenant_id,location_id,support_session_id,action,subject_type,subject_id,before_data,after_data,actor_name_snapshot,request_id,created_at,created_by) VALUES ($1,$2,$3,'update','tenant',42,'{\"name\":\"old\"}','{\"name\":\"new\"}','System','00000000-0000-4000-8000-000000000001','2026-01-01T00:00:00Z',$4) RETURNING id",
        [tenant, location, session, actor],
      );
    const user = (
      await q.query(
        "INSERT INTO app_user (login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ('staff','hash',false,'active',now(),$1) RETURNING id",
        [actor],
      )
    )[0].id;
    const customer = (
      await q.query(
        "INSERT INTO customer (tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','B','B','1','active',now(),$2) RETURNING id",
        [b, actor],
      )
    )[0].id;
    const vehicle = (
      await q.query(
        "INSERT INTO vehicle (tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES ($1,'B','B','inactive',now(),$2) RETURNING id",
        [b, actor],
      )
    )[0].id;
    await q.startTransaction();
    const visit = (
      await q.query(
        "INSERT INTO service_visit (tenant_id,location_id,customer_id,vehicle_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by) VALUES ($1,$2,$3,$4,'Name','B',0,'Service','open',now(),$5) RETURNING id",
        [b, locations[1].id, customer, vehicle, actor],
      )
    )[0].id;
    await q.query(
      "INSERT INTO visit_handover (tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES ($1,$2,'dropoff','Person','1',$3,now(),$4)",
      [b, visit, user, actor],
    );
    await q.commitTransaction();
    const event = (await insert(a, locations[0].id, null))[0].id;
    await insert(null, null, null);
    await expect(insert(a, locations[1].id, null)).rejects.toThrow();
    await expect(insert(a, null, support)).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO audit_event (tenant_id,visit_id,action,subject_type,subject_id,actor_name_snapshot,request_id,created_at,created_by) VALUES ($1,$2,'update','visit',42,'System','00000000-0000-4000-8000-000000000001',now(),$3)",
        [a, visit, actor],
      ),
    ).rejects.toThrow();
    await q.query(
      "INSERT INTO audit_event (tenant_id,visit_id,action,subject_type,subject_id,actor_name_snapshot,request_id,created_at,created_by) VALUES ($1,$2,'update','visit',42,'System','00000000-0000-4000-8000-000000000001',now(),$3)",
      [b, visit, actor],
    );
    await expect(insert(null, locations[0].id, null)).rejects.toThrow();
    await expect(
      q.query("UPDATE audit_event SET action='altered' WHERE id=$1", [event]),
    ).rejects.toThrow();
    await expect(
      q.query("DELETE FROM audit_event WHERE id=$1", [event]),
    ).rejects.toThrow();
    const privileges = (
      await q.query(
        "SELECT has_table_privilege($1,'audit_event','SELECT') AS can_read, has_table_privilege($1,'audit_event','INSERT') AS can_insert, has_table_privilege($1,'audit_event','UPDATE') AS can_update, has_table_privilege($1,'audit_event','DELETE') AS can_delete",
        [role],
      )
    )[0];
    expect(privileges).toEqual({
      can_read: true,
      can_insert: true,
      can_update: false,
      can_delete: false,
    });
    const indexes = (
      await q.query(
        "SELECT indexname FROM pg_indexes WHERE schemaname=$1 AND tablename='audit_event'",
        [schema],
      )
    ).map((r: { indexname: string }) => r.indexname);
    expect(indexes).toEqual(
      expect.arrayContaining([
        "audit_visit_timeline",
        "audit_subject_history",
        "audit_tenant_inspection",
      ]),
    );
    expect(
      (
        await q.query(
          "SELECT to_regclass('record_history') AS history, to_regclass('record_amendment') AS amendment",
        )
      )[0],
    ).toEqual({ history: null, amendment: null });
  });
  it("reverts and reapplies only audit and subsequent migrations", async () => {
    // Later RLS migrations refuse unsafe rollback while this test role retains grants.
    await q.query(`DROP OWNED BY ${role}`);
    const applied = (
      await q.query("SELECT count(*)::int AS n FROM migrations")
    )[0].n as number;
    for (let i = 0; i < applied; i++) {
      migrate("revert");
      if (
        (await q.query("SELECT to_regclass('audit_event') AS name"))[0].name ===
        null
      )
        break;
    }
    expect(
      (await q.query("SELECT to_regclass('audit_event') AS name"))[0].name,
    ).toBeNull();
    expect(
      (await q.query("SELECT to_regclass('service_visit') AS name"))[0].name,
    ).not.toBeNull();
    migrate("run");
    expect(
      (await q.query("SELECT count(*)::int AS n FROM migrations"))[0].n,
    ).toBe(applied);
  });
});
