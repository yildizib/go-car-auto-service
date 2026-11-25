import "reflect-metadata";
import { execFileSync } from "node:child_process";
import { Pool } from "pg";
import { DataSource, QueryRunner } from "typeorm";
import { PostgresPlatformTenantInspector } from "../src/adapters/persistence/platform-transaction";
import { withTenantTransaction } from "../src/adapters/persistence/tenant-transaction";

describe("tenant RLS on PostgreSQL", () => {
  let db: DataSource;
  let q: QueryRunner;
  let pool: Pool;
  let platformPool: Pool;
  const schema = `ge008_${process.pid}_${Date.now()}`;
  const role = `ge008_role_${process.pid}_${Date.now()}`;
  let roleCreated = false;
  jest.setTimeout(30000);
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url)
      throw new Error(
        "TEST_DATABASE_URL is required for RLS integration tests",
      );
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
        "test/historical-data-source.cjs",
      ],
      {
        env: {
          ...process.env,
          TEST_MIGRATION_TARGET: "1800000000005",
          DATABASE_URL: url,
          PGOPTIONS: `-c search_path=${schema}`,
        },
        stdio: "pipe",
      },
    );
    execFileSync(
      process.execPath,
      ["dist/adapters/persistence/provision-tenant-role.js"],
      {
        env: {
          ...process.env,
          TEST_MIGRATION_TARGET: "1800000000005",
          DATABASE_URL: url,
          PGOPTIONS: `-c search_path=${schema}`,
          TENANT_DB_ROLE: role,
          TENANT_DB_PASSWORD: "TestOnlyPassword1234",
        },
        stdio: "pipe",
      },
    );
    roleCreated = true;
    platformPool = new Pool({
      connectionString: url,
      options: `-c search_path=${schema}`,
    });
    const connection = new URL(url);
    connection.username = role;
    connection.password = "TestOnlyPassword1234";
    pool = new Pool({
      connectionString: connection.toString(),
      options: `-c search_path=${schema}`,
      max: 2,
    });
  });
  afterAll(async () => {
    if (pool) await pool.end();
    if (platformPool) await platformPool.end();
    if (q) {
      if (roleCreated) await q.query(`DROP OWNED BY ${role}`);
      await q.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      if (roleCreated) await q.query(`DROP ROLE ${role}`);
      await q.release();
    }
    if (db?.isInitialized) await db.destroy();
  });
  it("denies absent context and isolates concurrent tenant transactions and locations", async () => {
    const system = (
      await q.query("SELECT id FROM actor WHERE system_key='system'")
    )[0].id;
    const tenants = await q.query(
      "INSERT INTO tenant (name,status,default_locale,created_at,created_by) VALUES ('A','active','en',now(),$1),('B','active','en',now(),$1) RETURNING id",
      [system],
    );
    const [a, b] = tenants.map((r: { id: string }) => r.id);
    const locations = await q.query(
      "INSERT INTO location (tenant_id,name,status,created_at,created_by) VALUES ($1,'A','active',now(),$3),($2,'B','active',now(),$3),($1,'A2','active',now(),$3) RETURNING id",
      [a, b, system],
    );
    const users = await q.query(
      "INSERT INTO app_user (login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ('a','x',false,'active',now(),$1),('b','x',false,'active',now(),$1) RETURNING id",
      [system],
    );
    const actors = await q.query(
      "INSERT INTO actor (kind,app_user_id,created_at) VALUES ('tenant_user',$1,now()),('tenant_user',$2,now()) RETURNING id",
      [users[0].id, users[1].id],
    );
    const members = await q.query(
      "INSERT INTO tenant_membership (tenant_id,user_id,display_name,status,created_at,created_by) VALUES ($1,$3,'A','active',now(),$5),($2,$4,'B','active',now(),$5) RETURNING id",
      [a, b, users[0].id, users[1].id, system],
    );
    await q.query(
      "INSERT INTO membership_location (tenant_id,membership_id,location_id,created_at,created_by) VALUES ($1,$3,$5,now(),$7),($2,$4,$6,now(),$7)",
      [
        a,
        b,
        members[0].id,
        members[1].id,
        locations[0].id,
        locations[1].id,
        system,
      ],
    );
    const requestId = "00000000-0000-4000-8000-000000000001";
    expect((await pool.query("SELECT id FROM location")).rowCount).toBe(0);
    expect(
      (
        await q.query(
          "SELECT has_schema_privilege($1,$2,'CREATE') AS can_create",
          [role, schema],
        )
      )[0].can_create,
    ).toBe(false);
    await expect(pool.query("SELECT * FROM platform_admin")).rejects.toThrow();
    await expect(pool.query("SELECT * FROM support_session")).rejects.toThrow();
    await expect(
      pool.query("UPDATE audit_event SET action='x'"),
    ).rejects.toThrow();
    await expect(pool.query("DELETE FROM audit_event")).rejects.toThrow();
    const gaps = await q.query(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
      WHERE n.nspname=$1 AND c.relkind='r' AND a.attname='tenant_id' AND NOT a.attisdropped AND
      (NOT c.relrowsecurity OR (SELECT count(*) FROM pg_policies p WHERE p.schemaname=n.nspname AND p.tablename=c.relname AND p.policyname IN ('tenant_read','tenant_insert','tenant_update','tenant_delete')) <> 4)`,
      [schema],
    );
    expect(gaps).toEqual([]);
    const allowed = { authorize: async () => true };
    await expect(
      new PostgresPlatformTenantInspector(pool, allowed).inspectTenant(a, {}),
    ).rejects.toThrow("Separate privileged platform role required");
    await expect(
      new PostgresPlatformTenantInspector(platformPool, {
        authorize: async () => false,
      }).inspectTenant(a, {}),
    ).rejects.toThrow("Platform authorization required");
    expect(
      await new PostgresPlatformTenantInspector(
        platformPool,
        allowed,
      ).inspectTenant(a, {}),
    ).toEqual({ id: a, name: "A", status: "active", defaultLocale: "en" });
    expect(
      await new PostgresPlatformTenantInspector(
        platformPool,
        allowed,
      ).inspectTenant("999999999", {}),
    ).toBeNull();
    await expect(
      withTenantTransaction(
        platformPool,
        { tenantId: a, actorId: actors[0].id, requestId },
        async () => null,
      ),
    ).rejects.toThrow("Unsafe tenant database role");
    await expect(pool.query("SELECT * FROM actor")).rejects.toThrow();
    await expect(pool.query("SELECT * FROM app_user")).rejects.toThrow();
    const read = (tenantId: string, actorId: string) =>
      withTenantTransaction(
        pool,
        { tenantId, actorId, requestId },
        async (client) =>
          (
            await client.query("SELECT name FROM location ORDER BY name")
          ).rows.map((x: { name: string }) => x.name),
      );
    expect(
      await Promise.all([read(a, actors[0].id), read(b, actors[1].id)]),
    ).toEqual([["A", "A2"], ["B"]]);
    await expect(read(a, actors[1].id)).rejects.toThrow(
      "Tenant membership required",
    );
    await expect(
      withTenantTransaction(
        pool,
        {
          tenantId: a,
          actorId: actors[0].id,
          requestId,
          write: { action: "test", locationId: locations[2].id },
        },
        async () => null,
      ),
    ).rejects.toThrow("Location assignment required");
    await expect(
      withTenantTransaction(
        pool,
        { tenantId: a, actorId: actors[0].id, requestId },
        async (client) => {
          await client.query(
            "INSERT INTO customer (tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','A','B','1','active',now(),$2)",
            [a, actors[0].id],
          );
        },
      ),
    ).rejects.toThrow();
    await expect(
      withTenantTransaction(
        pool,
        {
          tenantId: a,
          actorId: actors[0].id,
          requestId,
          write: { action: "test", locationId: locations[0].id },
        },
        async (client) => {
          await client.query(
            "INSERT INTO appointment (tenant_id,location_id,contact_name,contact_phone,scheduled_at,reason,status,created_at,created_by) VALUES ($1,$2,'X','1',now(),'reason','scheduled',current_setting('app.event_time')::timestamptz,$3)",
            [a, locations[2].id, actors[0].id],
          );
        },
      ),
    ).rejects.toThrow();
    await withTenantTransaction(
      pool,
      {
        tenantId: a,
        actorId: actors[0].id,
        requestId,
        write: { action: "create", locationId: locations[0].id },
      },
      async (client) => {
        await client.query(
          "INSERT INTO appointment (tenant_id,location_id,contact_name,contact_phone,scheduled_at,reason,status,created_at,created_by) VALUES ($1,$2,'X','1',now(),'reason','scheduled',current_setting('app.event_time')::timestamptz,$3)",
          [a, locations[0].id, actors[0].id],
        );
        expect(
          (
            await client.query("SELECT id FROM location WHERE id=$1", [
              locations[1].id,
            ])
          ).rowCount,
        ).toBe(0);
      },
    );
    const writeContext = {
      tenantId: a,
      actorId: actors[0].id,
      requestId,
      write: { action: "create", locationId: locations[0].id },
    };
    for (const forged of [system, actors[1].id]) {
      await expect(
        withTenantTransaction(pool, writeContext, async (client) =>
          client.query(
            "INSERT INTO appointment (tenant_id,location_id,contact_name,contact_phone,scheduled_at,reason,status,created_at,created_by) VALUES ($1,$2,'X','1',now(),'reason','scheduled',current_setting('app.event_time')::timestamptz,$3)",
            [a, locations[0].id, forged],
          ),
        ),
      ).rejects.toThrow();
    }
    await expect(
      withTenantTransaction(pool, writeContext, async (client) =>
        client.query(
          "INSERT INTO appointment (tenant_id,location_id,contact_name,contact_phone,scheduled_at,reason,status,created_at,created_by) VALUES ($1,$2,'X','1',now(),'reason','scheduled','2000-01-01T00:00:00Z',$3)",
          [a, locations[0].id, actors[0].id],
        ),
      ),
    ).rejects.toThrow();
    const existing = (
      await q.query("SELECT id FROM appointment WHERE tenant_id=$1", [a])
    )[0].id;
    for (const forged of [system, actors[1].id]) {
      await expect(
        withTenantTransaction(pool, writeContext, async (client) =>
          client.query(
            "UPDATE appointment SET updated_at=current_setting('app.event_time')::timestamptz,updated_by=$1 WHERE id=$2",
            [forged, existing],
          ),
        ),
      ).rejects.toThrow();
      await expect(
        withTenantTransaction(pool, writeContext, async (client) =>
          client.query(
            "UPDATE appointment SET updated_at=current_setting('app.event_time')::timestamptz,updated_by=$1,deleted_at=current_setting('app.event_time')::timestamptz,deleted_by=$2 WHERE id=$3",
            [actors[0].id, forged, existing],
          ),
        ),
      ).rejects.toThrow();
    }
    await q.query(
      "INSERT INTO membership_location (tenant_id,membership_id,location_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
      [a, members[0].id, locations[2].id, system],
    );
    const makeClosed = async (tenant: string, loc: string, staff: string) => {
      const customer = (
        await q.query(
          "INSERT INTO customer (tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','T','T','1','active',now(),$2) RETURNING id",
          [tenant, system],
        )
      )[0].id;
      const car = (
        await q.query(
          "INSERT INTO vehicle (tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES ($1,'T','T','inactive',now(),$2) RETURNING id",
          [tenant, system],
        )
      )[0].id;
      await q.startTransaction();
      const source = (
        await q.query(
          "INSERT INTO service_visit (tenant_id,location_id,customer_id,vehicle_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,closed_at,result_summary,created_at,created_by) VALUES ($1,$2,$3,$4,'T','T',0,'Repair','closed',now(),'Done',now(),$5) RETURNING id",
          [tenant, loc, customer, car, system],
        )
      )[0].id;
      await q.query(
        "INSERT INTO visit_handover (tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES ($1,$2,'dropoff','P','1',$3,now(),$4),($1,$2,'pickup','P',NULL,$3,now(),$4)",
        [tenant, source, staff, system],
      );
      await q.commitTransaction();
      return { customer, car, source };
    };
    const localSource = await makeClosed(a, locations[0].id, users[0].id);
    const foreignSource = await makeClosed(b, locations[1].id, users[1].id);
    const transfer = (
      tenant: string,
      loc: string,
      target: { customer: string; car: string; source: string },
    ) =>
      withTenantTransaction(
        pool,
        {
          tenantId: a,
          actorId: actors[0].id,
          requestId,
          write: { action: "visit.create", locationId: locations[2].id },
        },
        async (client) => {
          await client.query("SET LOCAL lock_timeout = '250ms'");
          const id = (
            await client.query(
              "INSERT INTO service_visit (tenant_id,location_id,customer_id,vehicle_id,previous_visit_id,transfer_reason,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by) VALUES ($1,$2,$3,$4,$5,'move','T','T',0,'Repair','open',current_setting('app.event_time')::timestamptz,$6) RETURNING id",
              [
                tenant,
                loc,
                target.customer,
                target.car,
                target.source,
                actors[0].id,
              ],
            )
          ).rows[0].id;
          await client.query(
            "INSERT INTO visit_handover (tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES ($1,$2,'dropoff','P','1',$3,current_setting('app.event_time')::timestamptz,$4)",
            [tenant, id, users[0].id, actors[0].id],
          );
        },
      );
    await q.startTransaction();
    await q.query(
      "UPDATE service_visit SET result_summary='amended' WHERE id=$1",
      [localSource.source],
    );
    await expect(transfer(a, locations[2].id, localSource)).rejects.toThrow(
      /lock timeout/,
    );
    await q.rollbackTransaction();
    await transfer(a, locations[2].id, localSource);
    await q.startTransaction();
    await q.query(
      "UPDATE service_visit SET result_summary='amended' WHERE id=$1",
      [foreignSource.source],
    );
    await expect(transfer(b, locations[1].id, foreignSource)).rejects.toThrow(
      /unauthorized transfer destination/,
    );
    await q.rollbackTransaction();
    const wrongLocationAppointment = (
      await q.query(
        "INSERT INTO appointment (tenant_id,location_id,contact_name,contact_phone,scheduled_at,reason,status,created_at,created_by) VALUES ($1,$2,'P','1',now(),'service','scheduled',now(),$3) RETURNING id",
        [a, locations[0].id, system],
      )
    )[0].id;
    await expect(
      withTenantTransaction(
        pool,
        {
          tenantId: a,
          actorId: actors[0].id,
          requestId,
          write: { action: "visit.create", locationId: locations[2].id },
        },
        async (client) =>
          client.query(
            "INSERT INTO service_visit (tenant_id,location_id,customer_id,vehicle_id,appointment_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by) VALUES ($1,$2,$3,$4,$5,'T','T',0,'Repair','open',current_setting('app.event_time')::timestamptz,$6)",
            [
              a,
              locations[2].id,
              localSource.customer,
              localSource.car,
              wrongLocationAppointment,
              actors[0].id,
            ],
          ),
      ),
    ).rejects.toThrow(/appointment not found/);
    const connection = new URL(process.env.TEST_DATABASE_URL!);
    connection.username = role;
    connection.password = "TestOnlyPassword1234";
    const reusePool = new Pool({
      connectionString: connection.toString(),
      options: `-c search_path=${schema}`,
      max: 1,
    });
    try {
      const seed = async () => {
        const c = await reusePool.connect();
        await c.query(
          "SELECT set_config('app.tenant_id',$1,false),set_config('app.actor_id',$2,false),set_config('app.request_id',$3,false)",
          [b, actors[1].id, requestId],
        );
        c.release();
      };
      await seed();
      await withTenantTransaction(
        reusePool,
        { tenantId: a, actorId: actors[0].id, requestId },
        async () => null,
      );
      expect((await reusePool.query("SELECT id FROM location")).rowCount).toBe(
        0,
      );
      await seed();
      await expect(
        withTenantTransaction(
          reusePool,
          { tenantId: a, actorId: actors[0].id, requestId },
          async () => {
            throw new Error("rollback");
          },
        ),
      ).rejects.toThrow("rollback");
      expect((await reusePool.query("SELECT id FROM location")).rowCount).toBe(
        0,
      );
    } finally {
      await reusePool.end();
    }
    await expect(
      withTenantTransaction(
        pool,
        {
          tenantId: a,
          actorId: actors[0].id,
          requestId,
          write: { action: "test", locationId: locations[0].id },
        },
        async () => {
          throw new Error("rollback");
        },
      ),
    ).rejects.toThrow("rollback");
    expect((await pool.query("SELECT id FROM location")).rowCount).toBe(0);
    expect(
      (
        await pool.query(
          "SELECT current_setting('app.tenant_id',true) AS tenant",
        )
      ).rows[0].tenant || null,
    ).toBeNull();
    const migrationEnv = {
      ...process.env,
      TEST_MIGRATION_TARGET: "1800000000005",
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      PGOPTIONS: `-c search_path=${schema}`,
    };
    const migrate = (action: "run" | "revert") =>
      execFileSync(
        process.execPath,
        [
          "node_modules/typeorm/cli.js",
          `migration:${action}`,
          "-d",
          "test/historical-data-source.cjs",
        ],
        { env: migrationEnv, stdio: "pipe" },
      );
    expect(() => migrate("revert")).toThrow();
    expect(
      (
        await q.query(
          "SELECT relrowsecurity FROM pg_class WHERE oid='location'::regclass",
        )
      )[0].relrowsecurity,
    ).toBe(true);
    await q.query(`DROP OWNED BY ${role}`);
    migrate("revert");
    await expect(pool.query("SELECT id FROM location")).rejects.toThrow();
    migrate("run");
  });
});
