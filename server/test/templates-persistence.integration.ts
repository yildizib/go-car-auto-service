import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { DataSource, EntityManager } from "typeorm";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";
import { runtimeEntities } from "../src/adapters/persistence/orm/runtime-entities";
import { withOrmTenantTransaction } from "../src/adapters/persistence/orm/tenant-scope";
import { ScopedDataSource } from "../src/adapters/persistence/orm/runtime-sources";
import {
  createTemplate,
  createRevision,
  editRevision,
  revisionDetail,
  transitionRevision,
  templateList,
} from "../src/adapters/persistence/templates/template.repository";

describe("template persistence and audit on PostgreSQL", () => {
  let f: TwoTenantFixture;
  let db: DataSource;
  let source: ScopedDataSource<"tenant">;
  const draft = {
    title: { tr: "Bakım", en: "Service", es: "Servicio" },
    suggestAtKm: 5000,
    items: [{ tr: "Fren", en: "Brake", es: "Freno" }],
  };
  const tx = <T>(
    action: string,
    work: (m: EntityManager) => Promise<T>,
    write = true,
  ) =>
    withOrmTenantTransaction(
      source,
      {
        tenantId: f.a.id,
        actorId: f.a.actor,
        requestId: randomUUID(),
        ...(write ? { write: { action, locationId: f.a.location } } : {}),
      },
      work,
    );
  jest.setTimeout(60000);
  beforeAll(async () => {
    if (!process.env.TEST_DATABASE_URL)
      throw new Error("TEST_DATABASE_URL required");
    f = await createTwoTenantFixture(process.env.TEST_DATABASE_URL);
    db = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities: [...runtimeEntities.tenant],
      extra: { options: `-c search_path=${f.schema}` },
    });
    await db.initialize();
    source = { role: "tenant", dataSource: db };
  });
  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
    if (f) await f.cleanup();
  });

  it("publishes once, reads the audit-derived time and rejects mutation", async () => {
    const created = await tx("template.create", (m) =>
      createTemplate(m, f.a.id, f.a.location, "M1", draft),
    );
    const id = created.revision.id;
    await tx("template.publish", (m) =>
      transitionRevision(
        m,
        f.a.id,
        f.a.location,
        id,
        created.revision.version,
        "publish",
      ),
    );
    const detail = await tx(
      "read",
      (m) => revisionDetail(m, f.a.id, id),
      false,
    );
    expect(detail.revision.status).toBe("published");
    const audit = await f.owner.query(
      "SELECT created_at,created_by,after_data FROM audit_event WHERE tenant_id=$1 AND subject_type='template_revision' AND subject_id=$2 AND action='template.publish'",
      [f.a.id, id],
    );
    expect(audit).toHaveLength(1);
    expect(detail.publishedAt).toBe(audit[0].created_at.toISOString());
    expect(audit[0].created_by).toBe(f.a.actor);
    expect(audit[0].after_data.status).toBe("published");
    await expect(
      tx("template.revision.edit", (m) =>
        editRevision(
          m,
          f.a.id,
          f.a.location,
          id,
          detail.revision.version,
          draft,
        ),
      ),
    ).rejects.toThrow("locked");
    await expect(
      tx("template.delete", (m) =>
        transitionRevision(
          m,
          f.a.id,
          f.a.location,
          id,
          detail.revision.version,
          "delete",
        ),
      ),
    ).rejects.toThrow("locked");
    const next = await tx("template.revision.create", (m) =>
      createRevision(
        m,
        f.a.id,
        f.a.location,
        created.template.id,
        created.template.version,
        draft,
      ),
    );
    expect(next.revisionNo).toBe(2);
    await expect(
      tx("template.revision.create", (m) =>
        createRevision(
          m,
          f.a.id,
          f.a.location,
          created.template.id,
          created.template.version,
          draft,
        ),
      ),
    ).rejects.toThrow("Version conflict");
  });

  it("isolates tenants and permits only assigned locations and granted permissions", async () => {
    const other = await withOrmTenantTransaction(
      source,
      { tenantId: f.b.id, actorId: f.b.actor, requestId: randomUUID() },
      (m) => templateList(m, f.b.id, 25, 0),
    );
    expect(other).toHaveLength(0);
    await expect(
      withOrmTenantTransaction(
        source,
        {
          tenantId: f.a.id,
          actorId: f.a.actor,
          requestId: randomUUID(),
          write: { action: "template.create", locationId: f.a.otherLocation },
        },
        (m) => createTemplate(m, f.a.id, f.a.otherLocation, "DENIED", draft),
      ),
    ).rejects.toThrow();
    await expect(
      withOrmTenantTransaction(
        source,
        {
          tenantId: f.a.id,
          actorId: f.a.readerActor,
          requestId: randomUUID(),
          write: { action: "template.create", locationId: f.a.location },
        },
        (m) => createTemplate(m, f.a.id, f.a.location, "DENIED", draft),
      ),
    ).rejects.toThrow();
  });

  it("preserves an operation snapshot after creating and editing a later revision", async () => {
    const created = await tx("template.create", (m) =>
      createTemplate(m, f.a.id, f.a.location, "SNAPSHOT", draft),
    );
    await tx("template.publish", (m) =>
      transitionRevision(
        m,
        f.a.id,
        f.a.location,
        created.revision.id,
        created.revision.version,
        "publish",
      ),
    );
    const original = await tx(
      "read",
      (m) => revisionDetail(m, f.a.id, created.revision.id),
      false,
    );
    const q = f.owner;
    await q.startTransaction();
    try {
      await q.query(
        "SELECT set_config('app.tenant_id',$1,true),set_config('app.actor_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
        [f.a.id, f.a.actor, randomUUID(), new Date().toISOString()],
      );
      const customer = (
        await q.query(
          "INSERT INTO customer(tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','Test','Customer','1','active',now(),$2) RETURNING id",
          [f.a.id, f.a.actor],
        )
      )[0].id;
      const vehicle = (
        await q.query(
          "INSERT INTO vehicle(tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES ($1,'SNAP','SNAP','active',now(),$2) RETURNING id",
          [f.a.id, f.a.actor],
        )
      )[0].id;
      await q.query(
        "INSERT INTO vehicle_customer(tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES ($1,$2,$3,now(),now(),$4)",
        [f.a.id, vehicle, customer, f.a.actor],
      );
      const visit = (
        await q.query(
          "INSERT INTO service_visit(tenant_id,location_id,customer_id,vehicle_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by) VALUES ($1,$2,$3,$4,'Test','SNAP',1,'work','open',now(),$5) RETURNING id",
          [f.a.id, f.a.location, customer, vehicle, f.a.actor],
        )
      )[0].id;
      const user = (
        await q.query("SELECT app_user_id FROM actor WHERE id=$1", [f.a.actor])
      )[0].app_user_id;
      await q.query(
        "INSERT INTO visit_handover(tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES ($1,$2,'dropoff','Test','1',$3,now(),$4)",
        [f.a.id, visit, user, f.a.actor],
      );
      const operation = (
        await q.query(
          "INSERT INTO service_operation(tenant_id,visit_id,template_revision_id,kind,created_at,created_by) VALUES ($1,$2,$3,'maintenance',now(),$4) RETURNING id",
          [f.a.id, visit, created.revision.id, f.a.actor],
        )
      )[0].id;
      await q.query(
        "INSERT INTO operation_checklist_item(tenant_id,operation_id,template_item_id,sort_order,label_tr_snapshot,label_en_snapshot,label_es_snapshot,status,created_at,created_by) VALUES ($1,$2,$3,0,$4,$5,$6,'pending',now(),$7)",
        [
          f.a.id,
          operation,
          original.items[0].id,
          draft.items[0].tr,
          draft.items[0].en,
          draft.items[0].es,
          f.a.actor,
        ],
      );
      await q.commitTransaction();
      const next = await tx("template.revision.create", (m) =>
        createRevision(
          m,
          f.a.id,
          f.a.location,
          created.template.id,
          created.template.version,
          draft,
        ),
      );
      await tx("template.revision.edit", (m) =>
        editRevision(m, f.a.id, f.a.location, next.id, next.version, {
          ...draft,
          items: [{ tr: "Yeni", en: "New", es: "Nuevo" }],
        }),
      );
      const rows = await q.query(
        "SELECT label_tr_snapshot,label_en_snapshot,label_es_snapshot FROM operation_checklist_item WHERE tenant_id=$1 AND operation_id=$2",
        [f.a.id, operation],
      );
      expect(rows).toEqual([
        {
          label_tr_snapshot: "Fren",
          label_en_snapshot: "Brake",
          label_es_snapshot: "Freno",
        },
      ]);
    } catch (e) {
      if (q.isTransactionActive) await q.rollbackTransaction();
      throw e;
    }
  });
});
