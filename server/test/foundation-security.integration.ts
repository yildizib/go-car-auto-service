import "reflect-metadata";
import { randomUUID } from "node:crypto";
import {
  hasPermission,
  setGrant,
} from "../src/adapters/persistence/permissions/permission-repository";
import { withTenantTransaction } from "../src/adapters/persistence/tenant-transaction";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

describe("integrated tenant security foundation", () => {
  let f: TwoTenantFixture;
  jest.setTimeout(60000);
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url)
      throw new Error("TEST_DATABASE_URL is required for the security gate");
    f = await createTwoTenantFixture(url);
  });
  afterAll(async () => {
    if (f) await f.cleanup();
  });
  it("combines migrations, RLS, permissions and atomic audit with two tenants", async () => {
    const { a, b, pool, owner, schema } = f;
    // Generate PostgreSQL's canonical expression from an independent reference,
    // so a named policy weakened to TRUE (or broadened with OR) cannot pass.
    await owner.query(
      "CREATE TEMP TABLE expected_tenant_policy (tenant_id bigint)",
    );
    await owner.query(`CREATE POLICY expected_tenant_read ON expected_tenant_policy FOR SELECT USING (
      tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::bigint
      AND NULLIF(current_setting('app.actor_id', true), '') IS NOT NULL
      AND NULLIF(current_setting('app.request_id', true), '') IS NOT NULL
      AND tenant_context_member())`);
    const expected = (
      await owner.query(
        "SELECT pg_get_expr(polqual,polrelid) AS expr FROM pg_policy WHERE polrelid='expected_tenant_policy'::regclass AND polname='expected_tenant_read'",
      )
    )[0].expr;
    const policyGaps = () =>
      owner.query(
        `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
      WHERE n.nspname=$1 AND c.relkind='r' AND a.attname='tenant_id' AND NOT a.attisdropped AND (NOT c.relrowsecurity OR
      (SELECT count(*) FROM pg_policies p WHERE p.schemaname=n.nspname AND p.tablename=c.relname AND (p.policyname,p.cmd) IN (('tenant_read','SELECT'),('tenant_insert','INSERT'),('tenant_update','UPDATE'),('tenant_delete','DELETE'))) <> 4 OR
      (SELECT count(*) FROM pg_policies p WHERE p.schemaname=n.nspname AND p.tablename=c.relname) <> 4 OR
      (SELECT pg_get_expr(p.polqual,p.polrelid) FROM pg_policy p WHERE p.polrelid=c.oid AND p.polname='tenant_read') IS DISTINCT FROM $2 OR
      NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid AND p.polname='tenant_read' AND p.polpermissive AND p.polroles='{0}'::oid[]))`,
        [schema, expected],
      );
    // Build expected write expressions independently on one temporary table at
    // a time; use matching relation names so PostgreSQL deparses nested checks
    // exactly as it does for the production table.
    const scope = `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::bigint
      AND NULLIF(current_setting('app.actor_id', true), '') IS NOT NULL
      AND NULLIF(current_setting('app.request_id', true), '') IS NOT NULL AND ${schema}.tenant_context_member()`;
    const write = `NULLIF(current_setting('app.action', true), '') IS NOT NULL
      AND NULLIF(current_setting('app.event_time', true), '') IS NOT NULL AND ${schema}.tenant_context_location()`;
    const locationRules: Record<string, string> = {
      appointment: `location_id = NULLIF(current_setting('app.location_id',true),'')::bigint`,
      service_visit: `location_id = NULLIF(current_setting('app.location_id',true),'')::bigint`,
      visit_handover: `EXISTS (SELECT 1 FROM service_visit v WHERE v.tenant_id=visit_handover.tenant_id AND v.id=visit_handover.visit_id AND v.location_id=NULLIF(current_setting('app.location_id',true),'')::bigint)`,
      service_operation: `EXISTS (SELECT 1 FROM service_visit v WHERE v.tenant_id=service_operation.tenant_id AND v.id=service_operation.visit_id AND v.location_id=NULLIF(current_setting('app.location_id',true),'')::bigint)`,
      visit_media: `EXISTS (SELECT 1 FROM service_visit v WHERE v.tenant_id=visit_media.tenant_id AND v.id=visit_media.visit_id AND v.location_id=NULLIF(current_setting('app.location_id',true),'')::bigint)`,
      intake_capture: `EXISTS (SELECT 1 FROM service_visit v WHERE v.tenant_id=intake_capture.tenant_id AND v.id=intake_capture.visit_id AND v.location_id=NULLIF(current_setting('app.location_id',true),'')::bigint)`,
      operation_part: `EXISTS (SELECT 1 FROM service_operation o JOIN service_visit v ON v.tenant_id=o.tenant_id AND v.id=o.visit_id WHERE o.tenant_id=operation_part.tenant_id AND o.id=operation_part.operation_id AND v.location_id=NULLIF(current_setting('app.location_id',true),'')::bigint)`,
      operation_checklist_item: `EXISTS (SELECT 1 FROM service_operation o JOIN service_visit v ON v.tenant_id=o.tenant_id AND v.id=o.visit_id WHERE o.tenant_id=operation_checklist_item.tenant_id AND o.id=operation_checklist_item.operation_id AND v.location_id=NULLIF(current_setting('app.location_id',true),'')::bigint)`,
    };
    const writePolicyGaps = async () => {
      const actual = await owner.query(
        `SELECT c.relname,p.polname,p.polpermissive,p.polroles::text AS roles,
        pg_get_expr(p.polqual,p.polrelid) AS qual,pg_get_expr(p.polwithcheck,p.polrelid) AS check_expr
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_policy p ON p.polrelid=c.oid
        WHERE n.nspname=$1 AND p.polname IN ('tenant_insert','tenant_update','tenant_delete') ORDER BY c.relname,p.polname`,
        [schema],
      );
      const gaps: string[] = [];
      for (const table of [
        ...new Set(actual.map((row: { relname: string }) => row.relname)),
      ] as string[]) {
        if (!/^[a-z_]+$/.test(table)) throw new Error("Unexpected table name");
        const reference = `${scope} AND (${write}) AND (${locationRules[table] ?? "true"})`;
        await owner.query(
          `CREATE TEMP TABLE "${table}" (tenant_id bigint, location_id bigint, visit_id bigint, operation_id bigint)`,
        );
        try {
          await owner.query(
            `CREATE POLICY expected_insert ON pg_temp."${table}" FOR INSERT WITH CHECK (${reference})`,
          );
          await owner.query(
            `CREATE POLICY expected_update ON pg_temp."${table}" FOR UPDATE USING (${reference}) WITH CHECK (${reference})`,
          );
          await owner.query(
            `CREATE POLICY expected_delete ON pg_temp."${table}" FOR DELETE USING (${reference})`,
          );
          const ref = await owner.query(
            `SELECT polname,pg_get_expr(polqual,polrelid) AS qual,pg_get_expr(polwithcheck,polrelid) AS check_expr
            FROM pg_policy WHERE polrelid=$1::regclass ORDER BY polname`,
            [`pg_temp."${table}"`],
          );
          for (const [prod, test] of [
            ["tenant_insert", "expected_insert"],
            ["tenant_update", "expected_update"],
            ["tenant_delete", "expected_delete"],
          ]) {
            const observed = actual.find(
              (row: { relname: string; polname: string }) =>
                row.relname === table && row.polname === prod,
            );
            const required = ref.find(
              (row: { polname: string }) => row.polname === test,
            );
            if (
              !observed ||
              !required ||
              !observed.polpermissive ||
              observed.roles !== "{0}" ||
              observed.qual !== required.qual ||
              observed.check_expr !== required.check_expr
            )
              gaps.push(`${table}.${prod}`);
          }
        } finally {
          await owner.query(`DROP TABLE pg_temp."${table}"`);
        }
      }
      return gaps;
    };
    const auditGaps = () =>
      owner.query(
        `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname=$1 AND c.relkind='r' AND c.relname NOT IN ('audit_event','migrations')
      AND NOT EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace
        WHERE t.tgrelid=c.oid AND t.tgname='audit_row_change' AND NOT t.tgisinternal AND t.tgenabled IN ('O','A') AND t.tgtype=29 AND p.proname='audit_row_change' AND pn.nspname=n.nspname)`,
        [schema],
      );
    expect(await policyGaps()).toEqual([]);
    expect(await writePolicyGaps()).toEqual([]);
    expect(await auditGaps()).toEqual([]);
    try {
      await owner.query("ALTER POLICY tenant_read ON location USING (true)");
      expect(await policyGaps()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ relname: "location" }),
        ]),
      );
      const leaked = await withTenantTransaction(
        pool,
        { tenantId: b.id, actorId: b.actor, requestId: randomUUID() },
        async (client) =>
          (
            await client.query("SELECT id FROM location WHERE id=$1", [
              a.location,
            ])
          ).rowCount,
      );
      expect(leaked).toBe(1);
    } finally {
      await owner.query(
        `ALTER POLICY tenant_read ON location USING (${expected})`,
      );
    }
    try {
      await owner.query("ALTER POLICY tenant_read ON location TO CURRENT_USER");
      expect(await policyGaps()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ relname: "location" }),
        ]),
      );
    } finally {
      await owner.query("ALTER POLICY tenant_read ON location TO PUBLIC");
    }
    try {
      await owner.query("DROP POLICY tenant_read ON location");
      await owner.query(
        `CREATE POLICY tenant_read ON location AS RESTRICTIVE FOR SELECT TO PUBLIC USING (${expected})`,
      );
      expect(await policyGaps()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ relname: "location" }),
        ]),
      );
    } finally {
      await owner.query("DROP POLICY IF EXISTS tenant_read ON location");
      await owner.query(
        `CREATE POLICY tenant_read ON location AS PERMISSIVE FOR SELECT TO PUBLIC USING (${expected})`,
      );
    }
    const originalInsert = (
      await owner.query(
        "SELECT pg_get_expr(polwithcheck,polrelid) AS expr FROM pg_policy WHERE polrelid='service_operation'::regclass AND polname='tenant_insert'",
      )
    )[0].expr;
    try {
      await owner.query(
        "ALTER POLICY tenant_insert ON service_operation WITH CHECK (true)",
      );
      expect(await writePolicyGaps()).toContain(
        "service_operation.tenant_insert",
      );
    } finally {
      await owner.query(
        `ALTER POLICY tenant_insert ON service_operation WITH CHECK (${originalInsert})`,
      );
    }
    try {
      await owner.query(
        "ALTER TABLE customer ENABLE REPLICA TRIGGER audit_row_change",
      );
      expect(await auditGaps()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ relname: "customer" }),
        ]),
      );
    } finally {
      await owner.query("ALTER TABLE customer ENABLE TRIGGER audit_row_change");
    }
    expect(await policyGaps()).toEqual([]);
    expect(await writePolicyGaps()).toEqual([]);
    expect(await auditGaps()).toEqual([]);
    const role = (
      await pool.query(
        "SELECT r.rolsuper,r.rolbypassrls,r.rolcreaterole,has_schema_privilege(current_user,$1,'CREATE') AS schema_create FROM pg_roles r WHERE r.rolname=current_user",
        [schema],
      )
    ).rows[0];
    expect(role).toEqual({
      rolsuper: false,
      rolbypassrls: false,
      rolcreaterole: false,
      schema_create: false,
    });

    expect((await pool.query("SELECT id FROM customer")).rowCount).toBe(0);
    await expect(pool.query("SELECT * FROM platform_admin")).rejects.toThrow();
    const visibleLocations = await withTenantTransaction(
      pool,
      { tenantId: a.id, actorId: a.actor, requestId: randomUUID() },
      async (client) =>
        (
          await client.query(
            "SELECT id FROM location WHERE id=ANY($1::bigint[]) ORDER BY id",
            [[a.location, a.otherLocation]],
          )
        ).rows.map((row: { id: string }) => row.id),
    );
    expect(visibleLocations).toEqual([a.location, a.otherLocation]);
    const requestId = randomUUID();
    const context = {
      tenantId: a.id,
      actorId: a.actor,
      requestId,
      write: { action: "customer.create", locationId: a.location },
    };
    const customer = await withTenantTransaction(
      pool,
      context,
      async (client) => {
        expect(await hasPermission(client, "customer.create", a.location)).toBe(
          true,
        );
        return (
          await client.query(
            "INSERT INTO customer (tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','Gate','Test','1','active',current_setting('app.event_time')::timestamptz,$2) RETURNING id",
            [a.id, a.actor],
          )
        ).rows[0].id as string;
      },
    );
    expect(
      await withTenantTransaction(
        pool,
        { tenantId: a.id, actorId: a.actor, requestId: randomUUID() },
        async (client) =>
          (
            await client.query("SELECT id FROM customer WHERE id=$1", [
              customer,
            ])
          ).rowCount,
      ),
    ).toBe(1);
    const events = await owner.query(
      "SELECT action,tenant_id,created_by,request_id,after_data FROM audit_event WHERE subject_type='customer' AND subject_id=$1",
      [customer],
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: "customer.create",
      tenant_id: a.id,
      created_by: a.actor,
      request_id: requestId,
    });
    expect(events[0].after_data.first_name).toBe("Gate");
    expect(
      await withTenantTransaction(
        pool,
        { tenantId: b.id, actorId: b.actor, requestId: randomUUID() },
        async (client) =>
          (
            await client.query("SELECT id FROM customer WHERE id=$1", [
              customer,
            ])
          ).rowCount,
      ),
    ).toBe(0);
    await expect(
      withTenantTransaction(
        pool,
        { ...context, actorId: b.actor },
        async () => null,
      ),
    ).rejects.toThrow("Tenant membership required");
    await expect(
      withTenantTransaction(
        pool,
        {
          ...context,
          write: { action: "customer.create", locationId: a.otherLocation },
        },
        async () => null,
      ),
    ).rejects.toThrow("Location assignment required");
    await expect(
      withTenantTransaction(pool, context, (client) =>
        setGrant(client, "rolePermission", a.adminRole, "role.manage", false),
      ),
    ).rejects.toThrow();
    const permission = await withTenantTransaction(pool, context, (client) =>
      setGrant(client, "rolePermission", a.customRole, "customer.read", true),
    );
    const reader = {
      tenantId: a.id,
      actorId: a.readerActor,
      requestId: randomUUID(),
    };
    expect(
      await withTenantTransaction(pool, reader, (client) =>
        hasPermission(client, "customer.read", a.location),
      ),
    ).toBe(true);
    await withTenantTransaction(pool, context, (client) =>
      setGrant(client, "rolePermission", a.customRole, "customer.read", false),
    );
    expect(
      await withTenantTransaction(pool, reader, (client) =>
        hasPermission(client, "customer.read", a.location),
      ),
    ).toBe(false);
    const grantEvents = await owner.query(
      "SELECT action FROM audit_event WHERE subject_type='role_permission' AND subject_id=$1 ORDER BY id",
      [permission],
    );
    expect(grantEvents.map((row: { action: string }) => row.action)).toEqual([
      "grant.assign",
      "grant.revoke",
    ]);
    let rolledBackId = "";
    await expect(
      withTenantTransaction(pool, context, async (client) => {
        rolledBackId = (
          await client.query(
            "INSERT INTO customer (tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','Rollback','Test','1','active',current_setting('app.event_time')::timestamptz,$2) RETURNING id",
            [a.id, a.actor],
          )
        ).rows[0].id;
        throw new Error("deliberate rollback");
      }),
    ).rejects.toThrow("deliberate rollback");
    expect(
      (
        await owner.query(
          "SELECT count(*)::int AS n FROM customer WHERE id=$1",
          [rolledBackId],
        )
      )[0].n,
    ).toBe(0);
    expect(
      (
        await owner.query(
          "SELECT count(*)::int AS n FROM audit_event WHERE subject_type='customer' AND subject_id=$1",
          [rolledBackId],
        )
      )[0].n,
    ).toBe(0);
    await expect(
      pool.query("UPDATE audit_event SET action='forged'"),
    ).rejects.toThrow();
  });
});
