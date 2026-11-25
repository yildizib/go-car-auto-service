import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { DataSource, QueryRunner } from "typeorm";
import {
  AuditEventEntity,
  ChecklistTemplateEntity,
  IntakeCaptureEntity,
  MediaAssetEntity,
  OperationChecklistItemEntity,
  OperationPartEntity,
  ServiceOperationEntity,
  TemplateItemEntity,
  TemplateRevisionEntity,
  VisitMediaEntity,
} from "../src/adapters/persistence/orm/work-media.entity";
import { withOrmTenantTransaction } from "../src/adapters/persistence/orm/tenant-scope";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

const entities = [
  ChecklistTemplateEntity,
  TemplateRevisionEntity,
  TemplateItemEntity,
  ServiceOperationEntity,
  OperationChecklistItemEntity,
  OperationPartEntity,
  MediaAssetEntity,
  VisitMediaEntity,
  IntakeCaptureEntity,
  AuditEventEntity,
];

async function assertColumnParity(
  db: DataSource,
  owner: QueryRunner,
  schema: string,
): Promise<void> {
  for (const metadata of db.entityMetadatas) {
    const rows: Array<{
      column_name: string;
      data_type: string;
      is_nullable: string;
      is_identity: string;
      identity_generation: string | null;
      column_default: string | null;
    }> = await owner.query(
      "SELECT column_name,data_type,is_nullable,is_identity,identity_generation,column_default FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2",
      [schema, metadata.tableName],
    );
    expect(metadata.columns.map((c) => c.databaseName).sort()).toEqual(
      rows.map((c) => c.column_name).sort(),
    );
    for (const column of metadata.columns) {
      const row = rows.find((c) => c.column_name === column.databaseName)!;
      const type =
        column.type === "timestamptz"
          ? "timestamp with time zone"
          : column.type;
      expect([type, column.isNullable, column.isGenerated]).toEqual([
        row.data_type,
        row.is_nullable === "YES",
        row.is_identity === "YES",
      ]);
      if (column.databaseName === "id") {
        expect([
          column.generationStrategy,
          column.generatedIdentity,
          row.identity_generation,
        ]).toEqual(["identity", "ALWAYS", "ALWAYS"]);
      }
      if (column.databaseName === "version") {
        expect([column.default, row.column_default]).toEqual([1, "1"]);
      } else {
        expect(column.default).toBeUndefined();
        expect(row.column_default).toBeNull();
      }
    }
  }
}

async function assertConstraints(
  db: DataSource,
  owner: QueryRunner,
  schema: string,
): Promise<void> {
  expect(db.options.synchronize).toBe(false);
  expect(
    db.entityMetadatas.every((metadata) => metadata.synchronize === false),
  ).toBe(true);
  const diff = await db.driver.createSchemaBuilder().log();
  expect(diff.upQueries).toEqual([]);
  const constraints: Array<{ table_name: string; definition: string }> =
    await owner.query(
      `SELECT t.relname AS table_name, pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname=$1 AND c.contype IN ('f','u')`,
      [schema],
    );
  const expected: Record<string, string[]> = {
    checklist_template: ["UNIQUE (tenant_id, id)"],
    template_revision: [
      "UNIQUE (tenant_id, id)",
      "FOREIGN KEY (tenant_id, template_id) REFERENCES checklist_template(tenant_id, id)",
    ],
    template_item: [
      "UNIQUE (tenant_id, id)",
      "FOREIGN KEY (tenant_id, revision_id) REFERENCES template_revision(tenant_id, id)",
    ],
    service_operation: [
      "UNIQUE (tenant_id, id)",
      "UNIQUE (tenant_id, visit_id, id)",
      "FOREIGN KEY (tenant_id, visit_id) REFERENCES service_visit(tenant_id, id)",
      "FOREIGN KEY (tenant_id, template_revision_id) REFERENCES template_revision(tenant_id, id)",
    ],
    operation_checklist_item: [
      "UNIQUE (tenant_id, id)",
      "FOREIGN KEY (tenant_id, operation_id) REFERENCES service_operation(tenant_id, id)",
      "FOREIGN KEY (tenant_id, template_item_id) REFERENCES template_item(tenant_id, id)",
    ],
    operation_part: [
      "UNIQUE (tenant_id, id)",
      "FOREIGN KEY (tenant_id, operation_id) REFERENCES service_operation(tenant_id, id)",
    ],
    media_asset: ["UNIQUE (tenant_id, id)", "UNIQUE (storage_key)"],
    visit_media: [
      "UNIQUE (tenant_id, id)",
      "FOREIGN KEY (tenant_id, visit_id) REFERENCES service_visit(tenant_id, id)",
      "FOREIGN KEY (tenant_id, visit_id, operation_id) REFERENCES service_operation(tenant_id, visit_id, id)",
      "FOREIGN KEY (tenant_id, asset_id) REFERENCES media_asset(tenant_id, id)",
    ],
    intake_capture: [
      "UNIQUE (tenant_id, id)",
      "FOREIGN KEY (tenant_id, visit_id) REFERENCES service_visit(tenant_id, id)",
      "FOREIGN KEY (tenant_id, asset_id) REFERENCES media_asset(tenant_id, id)",
    ],
    audit_event: [
      "FOREIGN KEY (tenant_id, location_id) REFERENCES location(tenant_id, id)",
      "FOREIGN KEY (tenant_id, visit_id) REFERENCES service_visit(tenant_id, id)",
      "FOREIGN KEY (tenant_id, support_session_id) REFERENCES support_session(tenant_id, id)",
    ],
  };
  for (const [table, definitions] of Object.entries(expected)) {
    const actual = constraints
      .filter((c) => c.table_name === table)
      .map((c) => c.definition);
    expect(actual).toEqual(expect.arrayContaining(definitions));
  }
  const indexes: Array<{ indexname: string; indexdef: string }> =
    await owner.query(
      "SELECT indexname,indexdef FROM pg_indexes WHERE schemaname=$1",
      [schema],
    );
  for (const name of [
    "checklist_template_active_code",
    "template_revision_active_number",
    "template_item_active_order",
    "operation_checklist_order",
    "service_operation_visit",
    "visit_media_visit",
    "operation_part_operation",
    "audit_visit_timeline",
    "audit_subject_history",
    "audit_tenant_inspection",
  ]) {
    expect(indexes.map((index) => index.indexname)).toContain(name);
  }
  const indexColumns: Record<string, string> = {
    checklist_template_active_code: "UNIQUE INDEX|tenant_id, code",
    template_revision_active_number:
      "UNIQUE INDEX|tenant_id, template_id, revision_no",
    template_item_active_order:
      "UNIQUE INDEX|tenant_id, revision_id, sort_order",
    operation_checklist_order:
      "UNIQUE INDEX|tenant_id, operation_id, sort_order",
    service_operation_visit: "INDEX|tenant_id, visit_id",
    visit_media_visit: "INDEX|tenant_id, visit_id",
    operation_part_operation: "INDEX|tenant_id, operation_id",
    audit_visit_timeline: "INDEX|tenant_id, visit_id, created_at",
    audit_subject_history:
      "INDEX|tenant_id, subject_type, subject_id, created_at",
    audit_tenant_inspection: "INDEX|tenant_id, created_at, action",
  };
  for (const [name, signature] of Object.entries(indexColumns)) {
    const [kind, columns] = signature.split("|");
    const definition = indexes.find(
      (index) => index.indexname === name,
    )!.indexdef;
    expect(definition).toContain(kind);
    expect(definition).toContain(`(${columns})`);
    if (kind === "INDEX") expect(definition).not.toContain("UNIQUE INDEX");
  }
  for (const name of [
    "checklist_template_active_code",
    "template_revision_active_number",
    "template_item_active_order",
    "service_operation_visit",
    "visit_media_visit",
    "operation_part_operation",
  ]) {
    expect(
      indexes.find((index) => index.indexname === name)?.indexdef,
    ).toContain("WHERE (deleted_at IS NULL)");
  }
}

describe("work, media and audit entity mappings", () => {
  let f: TwoTenantFixture;
  let db: DataSource;
  jest.setTimeout(60000);
  beforeAll(async () => {
    f = await createTwoTenantFixture(process.env.TEST_DATABASE_URL!);
    db = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities,
      synchronize: false,
      migrationsRun: false,
      extra: { options: `-c search_path=${f.schema}` },
    });
    await db.initialize();
  });
  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
    if (f) await f.cleanup();
  });

  it("matches migrated columns, types, nullability and generated identities", async () => {
    await assertColumnParity(db, f.owner, f.schema);
  });

  it("leaves migration-owned schema untouched and retains tenant constraints and indexes", async () => {
    await assertConstraints(db, f.owner, f.schema);
  });

  it("round trips media sizes without losing bigint precision", async () => {
    const source = { role: "tenant" as const, dataSource: db };
    const context = {
      tenantId: f.a.id,
      actorId: f.a.actor,
      requestId: randomUUID(),
      write: { locationId: f.a.location, action: "create" },
    };
    const asset = await withOrmTenantTransaction(
      source,
      context,
      async (manager) => {
        const [{ event_time }] = await manager.query(
          "SELECT current_setting('app.event_time') AS event_time",
        );
        return manager.getRepository(MediaAssetEntity).save({
          tenantId: f.a.id,
          storageKey: "entity-test-key",
          mimeType: "image/png",
          sizeBytes: "9007199254740993",
          sha256: "test",
          status: "active",
          version: "1",
          createdAt: new Date(event_time),
          createdBy: f.a.actor,
        });
      },
    );
    const loaded = await withOrmTenantTransaction(
      source,
      { tenantId: f.a.id, actorId: f.a.actor, requestId: randomUUID() },
      (manager) =>
        manager
          .getRepository(MediaAssetEntity)
          .findOneByOrFail({ id: asset.id }),
    );
    expect(loaded.sizeBytes).toBe("9007199254740993");
  });

  it("round trips arbitrary precision part quantities", async () => {
    const source = { role: "tenant" as const, dataSource: db };
    const context = {
      tenantId: f.a.id,
      actorId: f.a.actor,
      requestId: randomUUID(),
      write: { locationId: f.a.location, action: "create" },
    };
    const [{ id: user }] = await f.owner.query(
      "SELECT app_user_id AS id FROM actor WHERE id=$1",
      [f.a.actor],
    );
    const part = await withOrmTenantTransaction(
      source,
      context,
      async (manager) => {
        const [{ event_time }] = await manager.query(
          "SELECT current_setting('app.event_time') AS event_time",
        );
        const time = new Date(event_time);
        // Unmapped prerequisite rows are fixtures; work rows use repositories.
        const [{ id: customer }] = await manager.query(
          "INSERT INTO customer(tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','Test','Person','1','active',$3,$2) RETURNING id",
          [f.a.id, f.a.actor, time],
        );
        const [{ id: vehicle }] = await manager.query(
          "INSERT INTO vehicle(tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES ($1,'P','P','active',$3,$2) RETURNING id",
          [f.a.id, f.a.actor, time],
        );
        await manager.query(
          "INSERT INTO vehicle_customer(tenant_id,vehicle_id,customer_id,valid_from,created_at,created_by) VALUES ($1,$2,$3,$5,$5,$4)",
          [f.a.id, vehicle, customer, f.a.actor, time],
        );
        const [{ id: visit }] = await manager.query(
          "INSERT INTO service_visit(tenant_id,location_id,customer_id,vehicle_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by) VALUES ($1,$2,$3,$4,'Test','P',1,'work','open',$6,$5) RETURNING id",
          [f.a.id, f.a.location, customer, vehicle, f.a.actor, time],
        );
        await manager.query(
          "INSERT INTO visit_handover(tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES ($1,$2,'dropoff','Test','1',$3,$5,$4)",
          [f.a.id, visit, user, f.a.actor, time],
        );
        const operation = await manager
          .getRepository(ServiceOperationEntity)
          .save({
            tenantId: f.a.id,
            visitId: visit,
            kind: "free",
            title: "Test",
            note: "Test",
            createdAt: time,
            createdBy: f.a.actor,
          });
        return manager.getRepository(OperationPartEntity).save({
          tenantId: f.a.id,
          operationId: operation.id,
          partName: "Part",
          quantity: "9007199254740993.1234567890123456789",
          createdAt: time,
          createdBy: f.a.actor,
        });
      },
    );
    const loaded = await withOrmTenantTransaction(
      source,
      { tenantId: f.a.id, actorId: f.a.actor, requestId: randomUUID() },
      (manager) =>
        manager
          .getRepository(OperationPartEntity)
          .findOneByOrFail({ id: part.id }),
    );
    expect(loaded.quantity).toBe("9007199254740993.1234567890123456789");
    expect(loaded.version).toBe("1");
  });

  it("isolates tenant repository reads and records immutable audit history", async () => {
    const source = { role: "tenant" as const, dataSource: db };
    const context = (tenant: typeof f.a, write = false) => ({
      tenantId: tenant.id,
      actorId: tenant.actor,
      requestId: randomUUID(),
      ...(write
        ? { write: { locationId: tenant.location, action: "create" } }
        : {}),
    });
    const saved = await withOrmTenantTransaction(
      source,
      context(f.a, true),
      async (manager) => {
        const [{ event_time }] = await manager.query(
          "SELECT current_setting('app.event_time') AS event_time",
        );
        return manager.getRepository(ChecklistTemplateEntity).save({
          tenantId: f.a.id,
          code: "entity-test",
          status: "draft",
          version: "1",
          createdAt: new Date(event_time),
          createdBy: f.a.actor,
        });
      },
    );
    expect(typeof saved.id).toBe("string");
    const mine = await withOrmTenantTransaction(
      source,
      context(f.a),
      (manager) =>
        manager
          .getRepository(ChecklistTemplateEntity)
          .findOneBy({ id: saved.id }),
    );
    const other = await withOrmTenantTransaction(
      source,
      context(f.b),
      (manager) =>
        manager
          .getRepository(ChecklistTemplateEntity)
          .findOneBy({ id: saved.id }),
    );
    expect(mine?.code).toBe("entity-test");
    expect(other).toBeNull();
    const events = await withOrmTenantTransaction(
      source,
      context(f.a),
      (manager) =>
        manager
          .getRepository(AuditEventEntity)
          .findBy({ subjectType: "checklist_template", subjectId: saved.id }),
    );
    expect(events).toHaveLength(1);
    expect(events[0].createdBy).toBe(f.a.actor);
    await expect(
      f.owner.query("UPDATE audit_event SET action=$1 WHERE id=$2", [
        "changed",
        events[0].id,
      ]),
    ).rejects.toThrow();
    await expect(
      f.owner.query("DELETE FROM audit_event WHERE id=$1", [events[0].id]),
    ).rejects.toThrow();
  });
});

it("preserves existing work and media rows and mapping parity after a historical upgrade", async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL required");
  const schema = `ge017_upgrade_${process.pid}_${Date.now()}`;
  const ownerDb = new DataSource({ type: "postgres", url });
  await ownerDb.initialize();
  const owner = ownerDb.createQueryRunner();
  await owner.connect();
  let mappedDb: DataSource | undefined;
  try {
    await owner.query(`CREATE SCHEMA ${schema}`);
    await owner.query(`SET search_path TO ${schema}`);
    const migrate = (source: string, target?: string) =>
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
    migrate("test/historical-data-source.cjs", "1800000000004");
    // These rows are historical test fixtures, inserted before audit triggers exist.
    const [{ id: actor }] = await owner.query(
      "SELECT id FROM actor WHERE system_key='system'",
    );
    const [{ id: tenant }] = await owner.query(
      "INSERT INTO tenant(name,status,default_locale,created_at,created_by) VALUES ('old','active','en',now(),$1) RETURNING id",
      [actor],
    );
    const [{ id: user }] = await owner.query(
      "INSERT INTO app_user(login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ('old-user','hash',false,'active',now(),$1) RETURNING id",
      [actor],
    );
    const [{ id: membership }] = await owner.query(
      "INSERT INTO tenant_membership(tenant_id,user_id,display_name,status,created_at,created_by) VALUES ($1,$2,'old','active',now(),$3) RETURNING id",
      [tenant, user, actor],
    );
    const [{ id: role }] = await owner.query(
      "INSERT INTO tenant_role(tenant_id,name,protected_admin,status,created_at,created_by) VALUES ($1,'admin',true,'active',now(),$2) RETURNING id",
      [tenant, actor],
    );
    await owner.query(
      "INSERT INTO membership_role(tenant_id,membership_id,role_id,created_at,created_by) VALUES ($1,$2,$3,now(),$4)",
      [tenant, membership, role, actor],
    );
    const [{ id: template }] = await owner.query(
      "INSERT INTO checklist_template(tenant_id,code,status,created_at,created_by) VALUES ($1,'old-template','draft',now(),$2) RETURNING id",
      [tenant, actor],
    );
    const [{ id: asset }] = await owner.query(
      "INSERT INTO media_asset(tenant_id,storage_key,mime_type,size_bytes,sha256,status,created_at,created_by) VALUES ($1,'old-key','image/png','9007199254740993','old-hash','active',now(),$2) RETURNING id",
      [tenant, actor],
    );
    migrate("dist/adapters/persistence/data-source.js");
    mappedDb = new DataSource({
      type: "postgres",
      url,
      entities,
      synchronize: false,
      migrationsRun: false,
      extra: { options: `-c search_path=${schema}` },
    });
    await mappedDb.initialize();
    expect(mappedDb.entityMetadatas).toHaveLength(10);
    await assertColumnParity(mappedDb, owner, schema);
    await assertConstraints(mappedDb, owner, schema);
    const savedTemplate = await mappedDb
      .getRepository(ChecklistTemplateEntity)
      .findOneByOrFail({ id: template });
    const savedAsset = await mappedDb
      .getRepository(MediaAssetEntity)
      .findOneByOrFail({ id: asset });
    expect([
      savedTemplate.tenantId,
      savedTemplate.code,
      savedTemplate.version,
    ]).toEqual([tenant, "old-template", "1"]);
    expect([savedAsset.tenantId, savedAsset.sizeBytes]).toEqual([
      tenant,
      "9007199254740993",
    ]);
  } finally {
    if (mappedDb?.isInitialized) await mappedDb.destroy();
    await owner.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await owner.release();
    await ownerDb.destroy();
  }
}, 60000);
