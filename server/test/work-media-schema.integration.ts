import "reflect-metadata";
import { execFileSync } from "node:child_process";
import { DataSource, QueryRunner } from "typeorm";

describe("work and media schema on PostgreSQL", () => {
  let db: DataSource;
  let q: QueryRunner;
  let actor: string;
  let a: string;
  let b: string;
  let visit: string;
  let otherVisit: string;
  let foreignVisit: string;
  const schema = `ge006_${process.pid}_${Date.now()}`;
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
          TEST_MIGRATION_TARGET: "1800000000003",
          DATABASE_URL: process.env.TEST_DATABASE_URL,
          PGOPTIONS: `-c search_path=${schema}`,
        },
        stdio: "pipe",
      },
    );
  jest.setTimeout(30000);
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url) throw new Error("TEST_DATABASE_URL is required");
    db = new DataSource({ type: "postgres", url });
    await db.initialize();
    q = db.createQueryRunner();
    await q.connect();
    await q.query(`CREATE SCHEMA ${schema}`);
    await q.query(`SET search_path TO ${schema}`);
    migrate("run");
    actor = (await q.query("SELECT id FROM actor WHERE system_key='system'"))[0]
      .id;
    const tenants = await q.query(
      "INSERT INTO tenant(name,status,default_locale,created_at,created_by) VALUES ('A','active','en',now(),$1),('B','active','en',now(),$1) RETURNING id",
      [actor],
    );
    [a, b] = tenants.map((r: { id: string }) => r.id);
    const loc = await q.query(
      "INSERT INTO location(tenant_id,name,status,created_at,created_by) VALUES ($1,'A','active',now(),$3),($2,'B','active',now(),$3) RETURNING id",
      [a, b, actor],
    );
    const cust = await q.query(
      "INSERT INTO customer(tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','A','A','1','active',now(),$3),($2,'person','B','B','2','active',now(),$3) RETURNING id",
      [a, b, actor],
    );
    const user = (
      await q.query(
        "INSERT INTO app_user(login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ('staff','hash',false,'active',now(),$1) RETURNING id",
        [actor],
      )
    )[0].id;
    await q.startTransaction();
    const cars = await q.query(
      "INSERT INTO vehicle(tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES ($1,'A','A','active',now(),$3),($2,'B','B','active',now(),$3) RETURNING id",
      [a, b, actor],
    );
    await q.query(
      "INSERT INTO vehicle_customer(tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES ($1,$3,$5,now(),now(),$7),($2,$4,$6,now(),now(),$7)",
      [a, b, cars[0].id, cars[1].id, cust[0].id, cust[1].id, actor],
    );
    const visits = await q.query(
      "INSERT INTO service_visit(tenant_id,location_id,customer_id,vehicle_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by) VALUES ($1,$3,$5,$7,'A','A',1,'work','open',now(),$9),($1,$3,$5,$7,'A','A',1,'work','open',now(),$9),($2,$4,$6,$8,'B','B',1,'work','open',now(),$9) RETURNING id",
      [
        a,
        b,
        loc[0].id,
        loc[1].id,
        cust[0].id,
        cust[1].id,
        cars[0].id,
        cars[1].id,
        actor,
      ],
    );
    [visit, otherVisit, foreignVisit] = visits.map((r: { id: string }) => r.id);
    await q.query(
      "INSERT INTO visit_handover(tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES ($1,$3,'dropoff','A','1',$6,now(),$7),($1,$4,'dropoff','A','1',$6,now(),$7),($2,$5,'dropoff','B','1',$6,now(),$7)",
      [a, b, visit, otherVisit, foreignVisit, user, actor],
    );
    await q.commitTransaction();
  });
  afterAll(async () => {
    if (q) {
      await q.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await q.release();
    }
    if (db?.isInitialized) await db.destroy();
  });
  it("freezes published revisions and rejects cross-tenant links", async () => {
    const template = (
      await q.query(
        "INSERT INTO checklist_template(tenant_id,code,status,created_at,created_by) VALUES ($1,'T','active',now(),$2) RETURNING id",
        [a, actor],
      )
    )[0].id;
    await expect(
      q.query(
        "INSERT INTO checklist_template(tenant_id,code,status,created_at,created_by) VALUES ($1,'T','active',now(),$2)",
        [a, actor],
      ),
    ).rejects.toThrow();
    const revision = (
      await q.query(
        "INSERT INTO template_revision(tenant_id,template_id,revision_no,title_tr,title_en,title_es,status,created_at,created_by) VALUES ($1,$2,1,'tr','en','es','draft',now(),$3) RETURNING id",
        [a, template, actor],
      )
    )[0].id;
    await expect(
      q.query(
        "INSERT INTO template_revision(tenant_id,template_id,revision_no,title_tr,title_en,title_es,status,created_at,created_by) VALUES ($1,$2,1,'tr','en','es','draft',now(),$3)",
        [b, template, actor],
      ),
    ).rejects.toThrow();
    const item = (
      await q.query(
        "INSERT INTO template_item(tenant_id,revision_id,sort_order,label_tr,label_en,label_es,created_at,created_by) VALUES ($1,$2,1,'tr','en','es',now(),$3) RETURNING id",
        [a, revision, actor],
      )
    )[0].id;
    await expect(
      q.query(
        "INSERT INTO service_operation(tenant_id,visit_id,template_revision_id,kind,created_at,created_by) VALUES ($1,$2,$3,'maintenance',now(),$4)",
        [a, visit, revision, actor],
      ),
    ).rejects.toThrow();
    await q.query(
      "UPDATE template_revision SET status='published',updated_at=now(),updated_by=$1 WHERE id=$2",
      [actor, revision],
    );
    await expect(
      q.query("UPDATE template_revision SET title_en='changed' WHERE id=$1", [
        revision,
      ]),
    ).rejects.toThrow();
    await expect(
      q.query("UPDATE template_item SET label_en='changed' WHERE id=$1", [
        item,
      ]),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO template_item(tenant_id,revision_id,sort_order,label_tr,label_en,label_es,created_at,created_by) VALUES ($1,$2,2,'tr','en','es',now(),$3)",
        [a, revision, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query("DELETE FROM template_item WHERE id=$1", [item]),
    ).rejects.toThrow();
    const operation = (
      await q.query(
        "INSERT INTO service_operation(tenant_id,visit_id,template_revision_id,kind,created_at,created_by) VALUES ($1,$2,$3,'maintenance',now(),$4) RETURNING id",
        [a, visit, revision, actor],
      )
    )[0].id;
    await expect(
      q.query(
        "INSERT INTO operation_checklist_item(tenant_id,operation_id,sort_order,label_tr_snapshot,label_en_snapshot,label_es_snapshot,status,created_at,created_by) VALUES ($1,$2,1,'t','e','s','not_applicable',now(),$3)",
        [a, operation, actor],
      ),
    ).rejects.toThrow();
    const snapshot = (
      await q.query(
        "INSERT INTO operation_checklist_item(tenant_id,operation_id,template_item_id,sort_order,label_tr_snapshot,label_en_snapshot,label_es_snapshot,status,created_at,created_by) VALUES ($1,$2,$3,1,'tr','en','es','pending',now(),$4) RETURNING id",
        [a, operation, item, actor],
      )
    )[0].id;
    await q.query(
      "UPDATE operation_checklist_item SET status='done',updated_at=now(),updated_by=$1 WHERE id=$2",
      [actor, snapshot],
    );
    await expect(
      q.query(
        "UPDATE operation_checklist_item SET label_en_snapshot='altered' WHERE id=$1",
        [snapshot],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO operation_part(tenant_id,operation_id,part_name,quantity,created_at,created_by) VALUES ($1,$2,'part',0,now(),$3)",
        [a, operation, actor],
      ),
    ).rejects.toThrow();
    const asset = (
      await q.query(
        "INSERT INTO media_asset(tenant_id,storage_key,mime_type,size_bytes,sha256,status,created_at,created_by) VALUES ($1,'opaque-key','image/jpeg',10,'hash','ready',now(),$2) RETURNING id",
        [a, actor],
      )
    )[0].id;
    await expect(
      q.query(
        "INSERT INTO visit_media(tenant_id,visit_id,operation_id,asset_id,purpose,created_at,created_by) VALUES ($1,$2,$3,$4,'work',now(),$5)",
        [a, otherVisit, operation, asset, actor],
      ),
    ).rejects.toThrow();
    await expect(
      q.query(
        "INSERT INTO visit_media(tenant_id,visit_id,asset_id,purpose,created_at,created_by) VALUES ($1,$2,$3,'work',now(),$4)",
        [b, foreignVisit, asset, actor],
      ),
    ).rejects.toThrow();
    await q.query(
      "INSERT INTO visit_media(tenant_id,visit_id,operation_id,asset_id,purpose,created_at,created_by) VALUES ($1,$2,$3,$4,'work',now(),$5)",
      [a, visit, operation, asset, actor],
    );
    await q.query(
      "INSERT INTO intake_capture(tenant_id,visit_id,field_name,confirmed_value,decision,created_at,created_by) VALUES ($1,$2,'vin','manual','manual',now(),$3)",
      [a, visit, actor],
    );
  });
  it("reverts and reapplies through the compiled CLI", async () => {
    const applied = (
      await q.query("SELECT count(*)::int AS n FROM migrations")
    )[0].n as number;
    for (let i = 0; i < applied; i++) {
      migrate("revert");
      if (
        (await q.query("SELECT to_regclass('media_asset') AS name"))[0].name ===
        null
      )
        break;
    }
    expect(
      (await q.query("SELECT to_regclass('media_asset') AS name"))[0].name,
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
