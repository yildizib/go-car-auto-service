import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { DataSource } from "typeorm";
import { AppointmentEntity } from "../src/adapters/persistence/orm/appointment.entity";
import { CustomerContactEntity } from "../src/adapters/persistence/orm/customer-contact.entity";
import { CustomerEntity } from "../src/adapters/persistence/orm/customer.entity";
import { ServiceVisitEntity } from "../src/adapters/persistence/orm/service-visit.entity";
import { VehicleCustomerEntity } from "../src/adapters/persistence/orm/vehicle-customer.entity";
import { VehicleEntity } from "../src/adapters/persistence/orm/vehicle.entity";
import { VisitHandoverEntity } from "../src/adapters/persistence/orm/visit-handover.entity";
import { withOrmTenantTransaction } from "../src/adapters/persistence/orm/tenant-scope";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

const entities = [
  CustomerEntity,
  CustomerContactEntity,
  VehicleEntity,
  VehicleCustomerEntity,
  AppointmentEntity,
  ServiceVisitEntity,
  VisitHandoverEntity,
];

describe("customer and visit entity mappings", () => {
  let f: TwoTenantFixture;
  let db: DataSource;
  jest.setTimeout(60000);
  beforeAll(async () => {
    if (!process.env.TEST_DATABASE_URL)
      throw new Error("TEST_DATABASE_URL is required");
    f = await createTwoTenantFixture(process.env.TEST_DATABASE_URL);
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

  it("maps every physical column and its type, nullability, default and identity", async () => {
    for (const entity of entities) {
      const metadata = db.getMetadata(entity);
      const physical = await f.owner.query(
        `SELECT column_name, data_type, is_nullable, column_default, is_identity, identity_generation FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2 ORDER BY ordinal_position`,
        [f.schema, metadata.tableName],
      );
      expect(metadata.columns.map((c) => c.databaseName).sort()).toEqual(
        physical.map((c: { column_name: string }) => c.column_name).sort(),
      );
      for (const column of metadata.columns) {
        const actual = physical.find(
          (c: { column_name: string }) => c.column_name === column.databaseName,
        );
        const type =
          column.type === "timestamptz"
            ? "timestamp with time zone"
            : column.type;
        expect(actual.data_type).toBe(type);
        expect(actual.is_nullable === "YES").toBe(column.isNullable);
        if (column.isGenerated) {
          expect(actual.is_identity).toBe("YES");
          expect(actual.identity_generation).toBe("ALWAYS");
        } else if (column.default !== undefined) {
          expect(String(actual.column_default)).toBe(String(column.default));
        } else expect(actual.column_default).toBeNull();
      }
      expect(metadata.relations).toHaveLength(0);
    }
  });

  it("preserves the seven table definitions through a historical migration upgrade", async () => {
    const schema = `ge016_upgrade_${randomBytes(8).toString("hex")}`;
    await f.owner.query(`CREATE SCHEMA ${schema}`);
    const runMigration = (historical: boolean) =>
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
            TEST_MIGRATION_TARGET: "1800000000002",
            PGOPTIONS: `-c search_path=${schema}`,
          },
          stdio: "pipe",
        },
      );
    try {
      runMigration(true);
      runMigration(false);
      const snapshot = (name: string) =>
        f.owner.query(
          `SELECT table_name, column_name, data_type, is_nullable, column_default, is_identity, identity_generation FROM information_schema.columns WHERE table_schema=$1 AND table_name=ANY($2::text[]) ORDER BY table_name, ordinal_position`,
          [name, entities.map((entity) => db.getMetadata(entity).tableName)],
        );
      expect(await snapshot(schema)).toEqual(await snapshot(f.schema));
    } finally {
      await f.owner.query(`DROP SCHEMA ${schema} CASCADE`);
    }
  });

  it("retains tenant-composite foreign keys and does not mutate the schema on initialization", async () => {
    const targets: Record<string, string[]> = {
      customer_contact: ["customer_id"],
      vehicle_customer: ["customer_id", "vehicle_id"],
      appointment: ["location_id", "customer_id", "vehicle_id"],
      service_visit: [
        "location_id",
        "customer_id",
        "vehicle_id",
        "appointment_id",
        "previous_visit_id",
      ],
      visit_handover: ["visit_id"],
    };
    const fingerprint = async () =>
      f.owner.query(
        `SELECT c.relname, pg_get_constraintdef(k.oid) AS definition
      FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname=$1 AND c.relname = ANY($2::text[]) ORDER BY c.relname, definition`,
        [f.schema, entities.map((entity) => db.getMetadata(entity).tableName)],
      );
    const indexes = async () =>
      f.owner.query(
        `SELECT t.relname AS table_name, i.relname AS index_name, x.indisunique AS is_unique,
          pg_get_indexdef(i.oid) AS definition, pg_get_expr(x.indpred, x.indrelid) AS predicate
        FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid
        JOIN pg_class t ON t.oid=x.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace
        WHERE n.nspname=$1 AND t.relname = ANY($2::text[])
        ORDER BY t.relname, i.relname`,
        [f.schema, entities.map((entity) => db.getMetadata(entity).tableName)],
      );
    const before = await fingerprint();
    const indexesBefore = await indexes();
    for (const [name, table, columns, predicate] of [
      [
        "customer_primary_contact",
        "customer_contact",
        "(tenant_id, customer_id)",
        "(is_primary AND (deleted_at IS NULL))",
      ],
      [
        "vehicle_current_customer",
        "vehicle_customer",
        "(tenant_id, vehicle_id)",
        "(valid_to IS NULL)",
      ],
      [
        "service_visit_appointment_unique",
        "service_visit",
        "(tenant_id, appointment_id)",
        "(appointment_id IS NOT NULL)",
      ],
    ]) {
      const index = indexesBefore.find(
        (row: { index_name: string }) => row.index_name === name,
      );
      expect(index).toEqual(
        expect.objectContaining({
          table_name: table,
          is_unique: true,
          predicate,
        }),
      );
      expect(index.definition).toContain(columns);
    }
    for (const [table, columns] of Object.entries(targets)) {
      for (const column of columns) {
        expect(
          before.some(
            (row: { relname: string; definition: string }) =>
              row.relname === table &&
              row.definition.startsWith(
                `FOREIGN KEY (tenant_id, ${column}) REFERENCES `,
              ) &&
              row.definition.includes("(tenant_id, id)"),
          ),
        ).toBe(true);
      }
    }
    const second = new DataSource({
      type: "postgres",
      url: f.pool.options.connectionString,
      entities,
      synchronize: false,
      migrationsRun: false,
      extra: { options: `-c search_path=${f.schema}` },
    });
    await second.initialize();
    try {
      expect(await fingerprint()).toEqual(before);
      expect(await indexes()).toEqual(indexesBefore);
    } finally {
      await second.destroy();
    }
  });

  it("persists large IDs with scoped repositories, tenant isolation and transactional audit", async () => {
    await f.owner.query(
      "SELECT setval(pg_get_serial_sequence('customer','id'), $1::bigint, false)",
      ["9007199254740993"],
    );
    const source = { role: "tenant" as const, dataSource: db };
    const run = <T>(
      tenant: typeof f.a,
      fn: Parameters<typeof withOrmTenantTransaction<T>>[2],
    ) =>
      withOrmTenantTransaction(
        source,
        {
          tenantId: tenant.id,
          actorId: tenant.actor,
          requestId: randomUUID(),
          write: { locationId: tenant.location, action: "test" },
        },
        fn,
      );
    const customer = await run(f.a, async (manager) => {
      const [{ event_time }] = await manager.query(
        "SELECT current_setting('app.event_time') AS event_time",
      );
      return manager.getRepository(CustomerEntity).save({
        tenantId: f.a.id,
        kind: "person",
        firstName: "Test",
        lastName: "Customer",
        phone: "123",
        status: "active",
        createdAt: new Date(event_time),
        createdBy: f.a.actor,
      });
    });
    expect(customer.id).toBe("9007199254740993");
    const found = await run(f.a, (manager) =>
      manager.getRepository(CustomerEntity).findOneBy({ id: customer.id }),
    );
    expect(found?.id).toBe(customer.id);
    expect(
      await run(f.b, (manager) =>
        manager.getRepository(CustomerEntity).findOneBy({ id: customer.id }),
      ),
    ).toBeNull();
    const events = await f.owner.query(
      "SELECT subject_id FROM audit_event WHERE subject_type='customer' AND subject_id=$1",
      [customer.id],
    );
    expect(events).toHaveLength(1);
    await expect(
      run(f.a, async (manager) => {
        const [{ event_time }] = await manager.query(
          "SELECT current_setting('app.event_time') AS event_time",
        );
        await manager.getRepository(CustomerEntity).update(
          { id: customer.id },
          {
            firstName: "Changed",
            updatedAt: new Date(event_time),
            updatedBy: f.a.actor,
          },
        );
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect(
      (
        await run(f.a, (manager) =>
          manager
            .getRepository(CustomerEntity)
            .findOneByOrFail({ id: customer.id }),
        )
      ).firstName,
    ).toBe("Test");
    expect(
      await f.owner.query(
        "SELECT subject_id FROM audit_event WHERE subject_type='customer' AND subject_id=$1",
        [customer.id],
      ),
    ).toHaveLength(1);
  });
});
