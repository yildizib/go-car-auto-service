import "reflect-metadata";
import { DataSource, QueryRunner } from "typeorm";
import { execFileSync } from "node:child_process";

describe("customer and vehicle migration on PostgreSQL", () => {
  let db: DataSource;
  let q: QueryRunner;
  let tenantA: string;
  let tenantB: string;
  let actor: string;
  const schema = `ge004_${process.pid}_${Date.now()}`;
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
          TEST_MIGRATION_TARGET: "1800000000001",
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
    actor = (await q.query("SELECT id FROM actor WHERE system_key='system'"))[0]
      .id;
    const rows = await q.query(
      "INSERT INTO tenant (name,status,default_locale,created_at,created_by) VALUES ('A','active','en',now(),$1),('B','active','en',now(),$1) RETURNING id",
      [actor],
    );
    [tenantA, tenantB] = rows.map((row: { id: string }) => row.id);
  });
  afterAll(async () => {
    if (q) {
      await q.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await q.release();
    }
    if (db?.isInitialized) await db.destroy();
  });
  const person = async (tenant: string) =>
    (
      await q.query(
        "INSERT INTO customer (tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','Ada','Test','123','active',now(),$2) RETURNING id",
        [tenant, actor],
      )
    )[0].id as string;
  const vehicle = async (
    tenant: string,
    plate: string,
    vin: string | null,
    owner?: string,
  ) => {
    const customer = owner ?? (await person(tenant));
    await q.startTransaction();
    try {
      const id = (
        await q.query(
          "INSERT INTO vehicle (tenant_id,plate,normalized_plate,vin,status,created_at,created_by) VALUES ($1,$2,$2,$3,'active',now(),$4) RETURNING id",
          [tenant, plate, vin, actor],
        )
      )[0].id as string;
      await q.query(
        "INSERT INTO vehicle_customer (tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES ($1,$2,$3,now()-interval '1 day',now(),$4)",
        [tenant, id, customer, actor],
      );
      await q.commitTransaction();
      return id;
    } catch (err) {
      await q.rollbackTransaction();
      throw err;
    }
  };
  it("requires a complete person and exactly one active organization contact", async () => {
    await expect(
      q.query(
        "INSERT INTO customer (tenant_id,kind,first_name,status,created_at,created_by) VALUES ($1,'person','Ada','active',now(),$2)",
        [tenantA, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO customer (tenant_id,kind,organization_name,status,created_at,created_by) VALUES ($1,'organization','Company','active',now(),$2)",
        [tenantA, actor],
      ),
    ).rejects.toThrow();
    await q.startTransaction();
    const org = (
      await q.query(
        "INSERT INTO customer (tenant_id,kind,organization_name,status,created_at,created_by) VALUES ($1,'organization','Company','active',now(),$2) RETURNING id",
        [tenantA, actor],
      )
    )[0].id;
    const contact = (
      await q.query(
        "INSERT INTO customer_contact (tenant_id,customer_id,full_name,phone,is_primary,created_at,created_by) VALUES ($1,$2,'Contact','123',true,now(),$3) RETURNING id",
        [tenantA, org, actor],
      )
    )[0].id;
    await q.commitTransaction();
    await expect(
      q.query(
        "INSERT INTO customer_contact (tenant_id,customer_id,full_name,phone,is_primary,created_at,created_by) VALUES ($1,$2,'Second','123',true,now(),$3)",
        [tenantA, org, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "UPDATE customer_contact SET deleted_at=now(),deleted_by=$1 WHERE id=$2",
        [actor, contact],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO customer_contact (tenant_id,customer_id,full_name,phone,created_at,created_by) VALUES ($1,$2,'Other','123',now(),$3)",
        [tenantB, org, actor],
      ),
    ).rejects.toThrow();
  });
  it("keeps tenant-scoped VIN and effective-dated ownership constraints", async () => {
    const a = await person(tenantA);
    const b = await person(tenantB);
    const v = await vehicle(tenantA, "foreign 123", "ab 123", a);
    await vehicle(tenantB, "foreign 123", "AB123");
    await vehicle(tenantA, "foreign 123", null);
    await expect(vehicle(tenantA, "different", "AB123")).rejects.toThrow();
    await q.query(
      "UPDATE vehicle SET status='inactive',updated_at=now(),updated_by=$1 WHERE id=$2",
      [actor, v],
    );
    await expect(
      vehicle(tenantA, "inactive-duplicate", "AB123"),
    ).rejects.toThrow();
    await q.query(
      "UPDATE vehicle SET status='active',updated_at=now(),updated_by=$1 WHERE id=$2",
      [actor, v],
    );
    await expect(
      q.query(
        "INSERT INTO vehicle_customer (tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES ($1,$2,$3,now(),now(),$4)",
        [tenantA, v, b, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO vehicle_customer (tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES ($1,$2,$3,now(),now(),$4)",
        [tenantA, v, a, actor],
      ),
    ).rejects.toThrow();
    await q.startTransaction();
    await q.query(
      "UPDATE vehicle_customer SET valid_to=now(),updated_at=now(),updated_by=$1 WHERE vehicle_id=$2",
      [actor, v],
    );
    await q.query(
      "INSERT INTO vehicle_customer (tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES ($1,$2,$3,now(),now(),$4)",
      [tenantA, v, a, actor],
    );
    await q.commitTransaction();
    expect(
      (
        await q.query(
          "SELECT count(*)::int AS n FROM vehicle_customer WHERE vehicle_id=$1",
          [v],
        )
      )[0].n,
    ).toBe(2);
    await q.query(
      "UPDATE vehicle SET deleted_at=now(),deleted_by=$1,updated_at=now(),updated_by=$1 WHERE id=$2",
      [actor, v],
    );
    await vehicle(tenantA, "another", "AB123");
    await expect(
      q.query(
        "UPDATE vehicle SET deleted_at=NULL,deleted_by=NULL,updated_at=now(),updated_by=$1 WHERE id=$2",
        [actor, v],
      ),
    ).rejects.toThrow();
  });
  it("protects active ownership and history", async () => {
    const owner = await person(tenantA);
    await expect(
      q.query(
        "INSERT INTO vehicle (tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES ($1,'X','X','active',now(),$2)",
        [tenantA, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO vehicle (tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES ($1,'X','  ','inactive',now(),$2)",
        [tenantA, actor],
      ),
    ).rejects.toThrow();
    const v = await vehicle(tenantA, "TEST-HISTORY", null, owner);
    const foreign = await vehicle(tenantB, "FOREIGN-HISTORY", null);
    const link = (
      await q.query("SELECT id FROM vehicle_customer WHERE vehicle_id=$1", [v])
    )[0].id;
    await expect(
      q.query(
        "INSERT INTO vehicle_customer (tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES ($1,$2,$3,now(),now(),$4)",
        [tenantA, foreign, owner, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "UPDATE vehicle_customer SET valid_to=now(),updated_at=now(),updated_by=$1 WHERE id=$2",
        [actor, link],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "UPDATE vehicle_customer SET valid_from=valid_from-interval '1 day' WHERE id=$1",
        [link],
      ),
    ).rejects.toThrow();
    await expect(
      q.query("UPDATE vehicle SET updated_at=now() WHERE id=$1", [v]),
    ).rejects.toThrow();
    await expect(
      q.query(
        "UPDATE vehicle SET created_at=created_at-interval '1 day' WHERE id=$1",
        [v],
      ),
    ).rejects.toThrow();
    await expect(
      q.query("DELETE FROM vehicle_customer WHERE id=$1", [link]),
    ).rejects.toThrow();
    await expect(
      q.query("DELETE FROM vehicle WHERE id=$1", [v]),
    ).rejects.toThrow();
    await expect(
      q.query("DELETE FROM customer WHERE id=$1", [owner]),
    ).rejects.toThrow();
    await q.startTransaction();
    await q.query(
      "UPDATE vehicle_customer SET valid_to=now(),updated_at=now(),updated_by=$1 WHERE id=$2",
      [actor, link],
    );
    await q.query(
      "INSERT INTO vehicle_customer (tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES ($1,$2,$3,now(),now(),$4)",
      [tenantA, v, owner, actor],
    );
    await q.commitTransaction();
    await expect(
      q.query(
        "UPDATE vehicle_customer SET valid_to=NULL,updated_at=now(),updated_by=$1 WHERE id=$2",
        [actor, link],
      ),
    ).rejects.toThrow();
  });
  it("permits atomic contact swaps and rejects reparenting the only primary", async () => {
    await q.startTransaction();
    const org = (
      await q.query(
        "INSERT INTO customer (tenant_id,kind,organization_name,status,created_at,created_by) VALUES ($1,'organization','SwapCo','active',now(),$2) RETURNING id",
        [tenantA, actor],
      )
    )[0].id;
    const first = (
      await q.query(
        "INSERT INTO customer_contact (tenant_id,customer_id,full_name,phone,is_primary,created_at,created_by) VALUES ($1,$2,'First','1',true,now(),$3) RETURNING id",
        [tenantA, org, actor],
      )
    )[0].id;
    const second = (
      await q.query(
        "INSERT INTO customer_contact (tenant_id,customer_id,full_name,phone,is_primary,created_at,created_by) VALUES ($1,$2,'Second','2',false,now(),$3) RETURNING id",
        [tenantA, org, actor],
      )
    )[0].id;
    await q.commitTransaction();
    await expect(
      q.query("DELETE FROM customer_contact WHERE id=$1", [first]),
    ).rejects.toThrow();
    const other = await person(tenantA);
    await expect(
      q.query("UPDATE customer_contact SET customer_id=$1 WHERE id=$2", [
        other,
        first,
      ]),
    ).rejects.toThrow();
    await q.startTransaction();
    await q.query(
      "UPDATE customer_contact SET is_primary=false,updated_at=now(),updated_by=$1 WHERE id=$2",
      [actor, first],
    );
    await q.query(
      "UPDATE customer_contact SET is_primary=true,updated_at=now(),updated_by=$1 WHERE id=$2",
      [actor, second],
    );
    await q.commitTransaction();
  });
  it("reverts and reapplies the customer migration without removing identity", async () => {
    const applied = (
      await q.query("SELECT count(*)::int AS n FROM migrations")
    )[0].n as number;
    for (let i = 0; i < applied; i++) {
      migrate("revert");
      if (
        (await q.query("SELECT to_regclass('vehicle') AS name"))[0].name ===
        null
      )
        break;
    }
    expect(
      (await q.query("SELECT to_regclass('vehicle') AS name"))[0].name,
    ).toBeNull();
    expect(
      (await q.query("SELECT to_regclass('actor') AS name"))[0].name,
    ).not.toBeNull();
    migrate("run");
    expect(
      (await q.query("SELECT count(*)::int AS n FROM migrations"))[0].n,
    ).toBe(applied);
  });
});
