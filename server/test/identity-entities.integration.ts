import "reflect-metadata";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { DataSource } from "typeorm";
import { identityEntities } from "../src/adapters/persistence/orm/identity-entities";
import { ActorEntity } from "../src/adapters/persistence/orm/actor.entity";
import { LocationEntity } from "../src/adapters/persistence/orm/location.entity";
import { withOrmTenantTransaction } from "../src/adapters/persistence/orm/tenant-scope";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

describe("identity entity mappings", () => {
  let f: TwoTenantFixture;
  let db: DataSource;
  let schemaBefore: unknown;
  const snapshot = async () => ({
    columns: await f.owner.query(
      `SELECT table_name,column_name,data_type,is_nullable,column_default,is_identity,identity_generation
       FROM information_schema.columns WHERE table_schema=$1 ORDER BY table_name,ordinal_position`,
      [f.schema],
    ),
    constraints: await f.owner.query(
      `SELECT t.relname AS table_name, c.conname, pg_get_constraintdef(c.oid) AS definition
       FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
       WHERE n.nspname=$1 ORDER BY t.relname,c.conname`,
      [f.schema],
    ),
    indexes: await f.owner.query(
      `SELECT t.relname AS table_name,i.relname AS index_name,pg_get_indexdef(i.oid) AS definition
       FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_class t ON t.oid=x.indrelid
       JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname=$1 ORDER BY t.relname,i.relname`,
      [f.schema],
    ),
  });
  jest.setTimeout(60000);
  beforeAll(async () => {
    f = await createTwoTenantFixture(process.env.TEST_DATABASE_URL!);
    schemaBefore = await snapshot();
    db = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities: identityEntities,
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
  const assertParity = async (schema: string) => {
    expect(db.entityMetadatas).toHaveLength(16);
    for (const entity of db.entityMetadatas) {
      const rows: {
        column_name: string;
        data_type: string;
        is_nullable: string;
        column_default: string | null;
        is_identity: string;
        identity_generation: string | null;
      }[] = await f.owner.query(
        `SELECT column_name, data_type, is_nullable, column_default, is_identity, identity_generation
         FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2 ORDER BY column_name`,
        [schema, entity.tableName],
      );
      expect(rows.map((r) => r.column_name)).toEqual(
        entity.columns.map((c) => c.databaseName).sort(),
      );
      for (const row of rows) {
        const column = entity.columns.find(
          (c) => c.databaseName === row.column_name,
        )!;
        const type =
          column.type === "timestamptz"
            ? "timestamp with time zone"
            : column.type;
        expect(type).toBe(row.data_type);
        expect(column.isNullable).toBe(row.is_nullable === "YES");
        expect(column.isGenerated).toBe(row.is_identity === "YES");
        if (column.isGenerated) expect(row.identity_generation).toBe("ALWAYS");
        else if (column.default !== undefined)
          expect(row.column_default).toBe(String(column.default));
        else expect(row.column_default).toBeNull();
      }
      expect(entity.relations).toHaveLength(0);
    }
  };
  it("matches every migrated column, type, nullability, default and identity strategy", async () => {
    await assertParity(f.schema);
    expect(await snapshot()).toEqual(schemaBefore);
    expect(db.options.synchronize).toBe(false);
    expect(db.options.migrationsRun).toBe(false);
  });
  it("matches all entities after a historical identity and permission upgrade", async () => {
    const schema = `ge014_upgrade_${randomBytes(8).toString("hex")}`;
    await f.owner.query(`CREATE SCHEMA ${schema}`);
    const migrate = (historical: boolean) =>
      execFileSync(
        process.execPath,
        [
          "node_modules/typeorm/cli.js",
          "migration:run",
          "-d",
          historical
            ? "test/historical-data-source.cjs"
            : "dist/adapters/persistence/data-source.js",
        ],
        {
          env: {
            ...process.env,
            DATABASE_URL: process.env.TEST_DATABASE_URL,
            TEST_MIGRATION_TARGET: "1800000000007",
            PGOPTIONS: `-c search_path=${schema}`,
          },
          stdio: "pipe",
        },
      );
    try {
      migrate(true);
      migrate(false);
      await assertParity(schema);
    } finally {
      await f.owner.query(`DROP SCHEMA ${schema} CASCADE`);
    }
  });
  it("preserves database-owned defaults and tenant grant constraints", async () => {
    const defaults: {
      table_name: string;
      column_name: string;
      column_default: string | null;
    }[] = await f.owner.query(
      `SELECT table_name,column_name,column_default FROM information_schema.columns
       WHERE table_schema=$1 AND (column_name='version' OR (table_name='tenant_role' AND column_name='protected_admin')
       OR (table_name='platform_mfa_challenge' AND column_name='failed_attempts'))`,
      [f.schema],
    );
    expect(
      defaults
        .filter((row) => row.column_name === "version")
        .every((row) => row.column_default === "1"),
    ).toBe(true);
    expect(
      defaults.find((row) => row.column_name === "protected_admin")
        ?.column_default,
    ).toBe("false");
    expect(
      defaults.find((row) => row.column_name === "failed_attempts")
        ?.column_default,
    ).toBe("0");
    const constraints: { definition: string }[] = await f.owner.query(
      `SELECT pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c
       JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
       WHERE n.nspname=$1 AND t.relname='membership_location'`,
      [f.schema],
    );
    const definitions = constraints.map((row) => row.definition);
    expect(definitions).toContain(
      "UNIQUE (tenant_id, membership_id, location_id)",
    );
    expect(definitions).toContain(
      "FOREIGN KEY (tenant_id, membership_id) REFERENCES tenant_membership(tenant_id, id)",
    );
    expect(definitions).toContain(
      "FOREIGN KEY (tenant_id, location_id) REFERENCES location(tenant_id, id)",
    );
  });
  it("audits a scoped write and rejects a guessed location from another tenant", async () => {
    const requestId = randomUUID();
    await withOrmTenantTransaction(
      { role: "tenant", dataSource: db },
      {
        tenantId: f.a.id,
        actorId: f.a.actor,
        requestId,
        write: { locationId: f.a.location, action: "update" },
      },
      async (manager) => {
        const [{ event_time }] = await manager.query(
          "SELECT current_setting('app.event_time') AS event_time",
        );
        const repo = manager.getRepository(LocationEntity);
        expect(
          (await repo.update({ id: f.b.location }, { name: "forbidden" }))
            .affected,
        ).toBe(0);
        expect(
          (
            await repo.update(
              { id: f.a.location },
              {
                name: "mapped location",
                updatedAt: new Date(event_time),
                updatedBy: f.a.actor,
              },
            )
          ).affected,
        ).toBe(1);
      },
    );
    const events = await f.owner.query(
      "SELECT subject_id,created_by FROM audit_event WHERE request_id=$1 AND subject_type='location'",
      [requestId],
    );
    expect(events).toEqual([
      { subject_id: f.a.location, created_by: f.a.actor },
    ]);
  });
  it("round trips bigint identifiers without numeric conversion", async () => {
    const id = "9007199254740993";
    await f.owner.query(
      "INSERT INTO actor (id,kind,system_key,created_at) OVERRIDING SYSTEM VALUE VALUES ($1,'system',$2,$3)",
      [id, `mapping-${randomUUID()}`, new Date()],
    );
    const owner = new DataSource({
      type: "postgres",
      url: process.env.TEST_DATABASE_URL,
      entities: identityEntities,
      extra: { options: `-c search_path=${f.schema}` },
    });
    await owner.initialize();
    try {
      expect(
        (await owner.getRepository(ActorEntity).findOneBy({ id }))?.id,
      ).toBe(id);
    } finally {
      await owner.destroy();
    }
  });
  it("keeps tenant repository reads constrained by the scoped transaction", async () => {
    const locations = await withOrmTenantTransaction(
      { role: "tenant", dataSource: db },
      { tenantId: f.a.id, actorId: f.a.actor, requestId: randomUUID() },
      (manager) => manager.getRepository(LocationEntity).find(),
    );
    expect(locations.map((location) => location.id).sort()).toEqual(
      [f.a.location, f.a.otherLocation].sort(),
    );
  });
});
