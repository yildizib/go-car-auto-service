import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { DataSource, EntityManager } from "typeorm";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";
import { runtimeEntities } from "../src/adapters/persistence/orm/runtime-entities";
import { ScopedDataSource } from "../src/adapters/persistence/orm/runtime-sources";
import { withOrmTenantTransaction } from "../src/adapters/persistence/orm/tenant-scope";
import {
  createTemplate,
  createRevision,
  editRevision,
  transitionRevision,
} from "../src/adapters/persistence/templates/template.repository";
import { OperationRepository } from "../src/adapters/persistence/operations/operation.repository";
import { permissionAllowed } from "../src/adapters/persistence/permissions/orm-permission-security";

describe("maintenance operation persistence", () => {
  let f: TwoTenantFixture;
  let db: DataSource;
  let source: ScopedDataSource<"tenant">;
  let visit: string;
  const draft = {
    title: { tr: "Bakım", en: "Service", es: "Servicio" },
    suggestAtKm: 5000,
    items: [
      { tr: "Fren", en: "Brake", es: "Freno" },
      { tr: "Yağ", en: "Oil", es: "Aceite" },
    ],
  };
  const tx = <T>(
    action: string,
    work: (m: EntityManager) => Promise<T>,
    write = true,
    actor?: string,
    location?: string,
  ) =>
    withOrmTenantTransaction(
      source,
      {
        tenantId: f.a.id,
        actorId: actor ?? f.a.actor,
        requestId: randomUUID(),
        ...(write
          ? { write: { action, locationId: location ?? f.a.location } }
          : {}),
      },
      work,
    );
  const repo = (m: EntityManager, location = f.a.location) =>
    new OperationRepository(m, f.a.id, location, async () => {});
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
          "INSERT INTO vehicle(tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES ($1,'OPER','OPER','active',now(),$2) RETURNING id",
          [f.a.id, f.a.actor],
        )
      )[0].id;
      await q.query(
        "INSERT INTO vehicle_customer(tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES ($1,$2,$3,now(),now(),$4)",
        [f.a.id, vehicle, customer, f.a.actor],
      );
      visit = (
        await q.query(
          "INSERT INTO service_visit(tenant_id,location_id,customer_id,vehicle_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by) VALUES ($1,$2,$3,$4,'Test','OPER',1,'work','open',now(),$5) RETURNING id",
          [f.a.id, f.a.location, customer, vehicle, f.a.actor],
        )
      )[0].id;
      const user = (
        await q.query("SELECT app_user_id FROM actor WHERE id=$1", [f.a.actor])
      )[0].app_user_id;
      await q.query(
        "INSERT INTO membership_location(tenant_id,membership_id,location_id,created_at,created_by) SELECT $1,id,$2,now(),$3 FROM tenant_membership WHERE tenant_id=$1 AND user_id=$4",
        [f.a.id, f.a.otherLocation, f.a.actor, user],
      );
      await q.query(
        "INSERT INTO visit_handover(tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES ($1,$2,'dropoff','Test','1',$3,now(),$4)",
        [f.a.id, visit, user, f.a.actor],
      );
      await q.commitTransaction();
    } catch (error) {
      await q.rollbackTransaction();
      throw error;
    }
  });
  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
    if (f) await f.cleanup();
  });

  it("rejects draft selection and atomically snapshots published labels, versions and audit", async () => {
    const template = await tx("template.create", (m) =>
      createTemplate(m, f.a.id, f.a.location, "OPER", draft),
    );
    await expect(
      tx("operation.create", (m) =>
        repo(m).create(visit, template.revision.id, {}),
      ),
    ).rejects.toThrow();
    expect(
      await f.owner.query(
        "SELECT id FROM service_operation WHERE visit_id=$1",
        [visit],
      ),
    ).toHaveLength(0);
    await tx("template.publish", (m) =>
      transitionRevision(
        m,
        f.a.id,
        f.a.location,
        template.revision.id,
        template.revision.version,
        "publish",
      ),
    );
    const created = await tx("operation.create", (m) =>
      repo(m).create(visit, template.revision.id, { note: "  note  " }),
    );
    expect(
      created.items.map((i) => [
        i.sortOrder,
        i.labelTrSnapshot,
        i.labelEnSnapshot,
        i.labelEsSnapshot,
      ]),
    ).toEqual([
      [0, "Fren", "Brake", "Freno"],
      [1, "Yağ", "Oil", "Aceite"],
    ]);
    expect(created.operation.createdBy).toBe(f.a.actor);
    expect(created.items[0].createdAt).toEqual(created.operation.createdAt);
    const next = await tx("template.revision.create", (m) =>
      createRevision(
        m,
        f.a.id,
        f.a.location,
        template.template.id,
        template.template.version,
        draft,
      ),
    );
    await tx("template.revision.edit", (m) =>
      editRevision(m, f.a.id, f.a.location, next.id, next.version, {
        ...draft,
        items: [{ tr: "Yeni", en: "New", es: "Nuevo" }],
      }),
    );
    const snapshot = await tx(
      "read",
      (m) => repo(m).detail(visit, created.operation.id),
      false,
    );
    expect(snapshot.items[0].labelEnSnapshot).toBe("Brake");
    const audit = await f.owner.query(
      "SELECT subject_type FROM audit_event WHERE action='operation.create' AND subject_id=ANY($1::bigint[])",
      [[created.operation.id, ...created.items.map((i) => i.id)]],
    );
    expect(
      audit.filter(
        (a: { subject_type: string }) =>
          a.subject_type === "operation_checklist_item",
      ),
    ).toHaveLength(2);
    const updated = await tx("checklist.update", (m) =>
      repo(m).updateItem(
        visit,
        created.operation.id,
        created.operation.version,
        created.items[0].id,
        created.items[0].version,
        { status: "done" },
      ),
    );
    expect(updated.items[0].updatedBy).toBe(f.a.actor);
    expect(updated.items[0].updatedAt).toMatch(/\.\d{6}Z$/);
    await expect(
      tx("checklist.update", (m) =>
        repo(m).updateItem(
          visit,
          created.operation.id,
          updated.operation.version,
          created.items[0].id,
          created.items[0].version,
          { status: "pending" },
        ),
      ),
    ).rejects.toThrow("conflict");
    await expect(
      tx("checklist.update", (m) =>
        repo(m).updateItem(
          visit,
          created.operation.id,
          created.operation.version,
          created.items[0].id,
          created.items[0].version,
          { status: "pending" },
        ),
      ),
    ).rejects.toThrow("conflict");
    await expect(
      tx("checklist.update", (m) =>
        repo(m).updateItem(
          visit,
          created.operation.id,
          updated.operation.version,
          created.items[0].id,
          updated.items[0].version,
          { status: "not_applicable" },
        ),
      ),
    ).rejects.toThrow();
    const unchanged = await tx(
      "read",
      (m) => repo(m).detail(visit, created.operation.id),
      false,
    );
    expect(unchanged.items[0].status).toBe("done");
    expect(unchanged.operation.version).toBe(updated.operation.version);
    await expect(
      tx(
        "operation.update_open",
        (m) =>
          repo(m).update(
            visit,
            created.operation.id,
            updated.operation.version,
            { note: "denied" },
          ),
        true,
        f.a.readerActor,
      ),
    ).rejects.toThrow();
    await expect(
      tx("operation.create", async (m) => {
        await repo(m).create(visit, template.revision.id, {});
        throw new Error("rollback probe");
      }),
    ).rejects.toThrow("rollback probe");
    expect(
      await f.owner.query(
        "SELECT id FROM service_operation WHERE visit_id=$1",
        [visit],
      ),
    ).toHaveLength(1);
    const crossLocation = await tx(
      "read",
      (m) => repo(m, f.a.otherLocation).detail(visit, created.operation.id),
      false,
    );
    expect(crossLocation.operation.id).toBe(created.operation.id);
    expect(
      await tx(
        "operation.update_open",
        (m) => permissionAllowed(m, "operation.update_open", f.a.otherLocation),
        true,
        f.a.actor,
        f.a.otherLocation,
      ),
    ).toBe(true);
    await expect(
      tx(
        "operation.update_open",
        (m) =>
          repo(m, f.a.otherLocation).update(
            visit,
            created.operation.id,
            updated.operation.version,
            {},
          ),
        true,
        f.a.actor,
        f.a.otherLocation,
      ),
    ).rejects.toThrow("forbidden");
    const afterWrongLocation = await tx(
      "read",
      (m) => repo(m).detail(visit, created.operation.id),
      false,
    );
    expect(afterWrongLocation.operation.version).toBe(
      updated.operation.version,
    );
    const race = await Promise.allSettled(
      ["first", "second"].map((note) =>
        tx("operation.update_open", (m) =>
          repo(m).update(
            visit,
            created.operation.id,
            updated.operation.version,
            { note },
          ),
        ),
      ),
    );
    expect(race.filter((result) => result.status === "fulfilled")).toHaveLength(
      1,
    );
    const rejected = race.filter((result) => result.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      kind: "conflict",
    });
    const afterRace = await tx(
      "read",
      (m) => repo(m).detail(visit, created.operation.id),
      false,
    );
    expect(afterRace.operation.version).toBe(
      (BigInt(updated.operation.version) + 1n).toString(),
    );
    expect(["first", "second"]).toContain(afterRace.operation.note);
    await f.owner.startTransaction();
    let freeId: string;
    try {
      await f.owner.query(
        "SELECT set_config('app.tenant_id',$1,true),set_config('app.actor_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
        [f.a.id, f.a.actor, randomUUID(), new Date().toISOString()],
      );
      const [free] = await f.owner.query(
        "INSERT INTO service_operation(tenant_id,visit_id,kind,title,created_at,created_by) VALUES($1,$2,'free','Existing',now(),$3) RETURNING id",
        [f.a.id, visit, f.a.actor],
      );
      freeId = free.id;
      await f.owner.commitTransaction();
    } catch (error) {
      await f.owner.rollbackTransaction();
      throw error;
    }
    await expect(
      tx("operation.update_open", (m) =>
        repo(m).update(visit, freeId, "1", { note: "not allowed" }),
      ),
    ).rejects.toThrow("not_found");
    await f.owner.startTransaction();
    try {
      await f.owner.query(
        "SELECT set_config('app.tenant_id',$1,true),set_config('app.actor_id',$2,true),set_config('app.request_id',$3,true),set_config('app.event_time',$4,true),set_config('app.action','fixture',true)",
        [f.a.id, f.a.actor, randomUUID(), new Date().toISOString()],
      );
      await f.owner.query(
        "UPDATE service_visit SET status='canceled', cancellation_reason='test', updated_at=now(), updated_by=$1 WHERE id=$2",
        [f.a.actor, visit],
      );
      await f.owner.commitTransaction();
    } catch (error) {
      await f.owner.rollbackTransaction();
      throw error;
    }
    await expect(
      tx("operation.update_open", (m) =>
        repo(m).update(
          visit,
          created.operation.id,
          afterRace.operation.version,
          {},
        ),
      ),
    ).rejects.toThrow("conflict");
    const afterClosed = await tx(
      "read",
      (m) => repo(m).detail(visit, created.operation.id),
      false,
    );
    expect(afterClosed.operation.version).toBe(afterRace.operation.version);
  });
});
