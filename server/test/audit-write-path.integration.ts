import "reflect-metadata";
import { execFileSync } from "node:child_process";
import { DataSource, QueryRunner } from "typeorm";
import { Pool } from "pg";
import { SecurityAuditAuthorizer } from "../src/ports/security-audit";
import { withTenantTransaction } from "../src/adapters/persistence/tenant-transaction";
import { SecurityAudit } from "../src/adapters/persistence/security-audit";

describe("canonical audit write path", () => {
  let db: DataSource;
  let q: QueryRunner;
  let pool: Pool;
  let tenantPool: Pool;
  let roleCreated = false;
  const role = `ge010_role_${process.pid}_${Date.now()}`;
  const schema = `ge010_${process.pid}_${Date.now()}`;
  const req = "00000000-0000-4000-8000-000000000001";
  const instant = "2026-01-02T03:04:05.000Z";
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
          DATABASE_URL: url,
          TEST_MIGRATION_TARGET: "1800000000006",
          PGOPTIONS: `-c search_path=${schema}`,
        },
        stdio: "pipe",
      },
    );
    pool = new Pool({
      connectionString: url,
      options: `-c search_path=${schema}`,
    });
  });
  afterAll(async () => {
    if (pool) await pool.end();
    if (tenantPool) await tenantPool.end();
    if (q) {
      if (roleCreated) await q.query(`DROP OWNED BY ${role}`);
      await q.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      if (roleCreated) await q.query(`DROP ROLE ${role}`);
      await q.release();
    }
    if (db?.isInitialized) await db.destroy();
  });
  it("audits successful writes once and rolls back with the business transaction", async () => {
    const system = (
      await q.query("SELECT id FROM actor WHERE system_key='system'")
    )[0].id;
    await expect(
      q.query(
        "INSERT INTO tenant (name,status,default_locale,created_at,created_by) VALUES ('missing','active','en',now(),$1)",
        [system],
      ),
    ).rejects.toThrow("audit context required");
    await q.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.request_id',$2,false),set_config('app.action','create',false),set_config('app.event_time',$3,false)",
      [system, req, instant],
    );
    const tenant = (
      await q.query(
        "INSERT INTO tenant (name,status,default_locale,created_at,created_by) VALUES ('A','active','en',$2,$1) RETURNING id",
        [system, instant],
      )
    )[0].id;
    await q.query("SELECT set_config('app.tenant_id',$1,false)", [tenant]);
    const user = (
      await q.query(
        "INSERT INTO app_user (login_name,password_hash,must_change_password,temp_password_expires_at,status,created_at,created_by) VALUES ('user','never-record-password',true,$2,'active',$2,$1) RETURNING id",
        [system, instant],
      )
    )[0].id;
    const userAudit = (
      await q.query(
        "SELECT tenant_id FROM audit_event WHERE subject_type='app_user' AND subject_id=$1",
        [user],
      )
    )[0];
    expect(userAudit.tenant_id).toBe(tenant);
    const tenantActor = (
      await q.query(
        "INSERT INTO actor (kind,app_user_id,created_at) VALUES ('tenant_user',$1,$2) RETURNING id",
        [user, instant],
      )
    )[0].id;
    expect(
      (
        await q.query(
          "SELECT tenant_id FROM audit_event WHERE subject_type='actor' AND subject_id=$1",
          [tenantActor],
        )
      )[0].tenant_id,
    ).toBe(tenant);
    const customer = (
      await q.query(
        "INSERT INTO customer (tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','A','B','1','active',$3,$2) RETURNING id",
        [tenant, system, instant],
      )
    )[0].id;
    await q.query(
      "SELECT set_config('app.action','customer.edit',false),set_config('app.reason','correction',false)",
    );
    await q.query(
      "UPDATE customer SET phone='2',updated_at=$1,updated_by=$2 WHERE id=$3",
      [instant, system, customer],
    );
    await q.query(
      "UPDATE customer SET deleted_at=$1,deleted_by=$2,updated_at=$1,updated_by=$2 WHERE id=$3",
      [instant, system, customer],
    );
    await q.query(
      "UPDATE customer SET deleted_at=NULL,deleted_by=NULL,updated_at=$1,updated_by=$2 WHERE id=$3",
      [instant, system, customer],
    );
    const events = await q.query(
      "SELECT action,subject_type,subject_id,after_data,reason,request_id,created_at FROM audit_event WHERE subject_type='customer' AND subject_id=$1 ORDER BY id",
      [customer],
    );
    expect(events.map((e: { action: string }) => e.action)).toEqual([
      "create",
      "customer.edit",
      "delete",
      "restore",
    ]);
    expect(
      events.every(
        (e: { request_id: string; created_at: Date }) =>
          e.request_id === req && e.created_at.toISOString() === instant,
      ),
    ).toBe(true);
    expect(events[1].reason).toBe("correction");
    const location = (
      await q.query(
        "INSERT INTO location (tenant_id,name,status,created_at,created_by) VALUES ($1,'A','active',$3,$2) RETURNING id",
        [tenant, system, instant],
      )
    )[0].id;
    const vehicle = (
      await q.query(
        "INSERT INTO vehicle (tenant_id,plate,normalized_plate,status,created_at,created_by) VALUES ($1,'A','A','inactive',$3,$2) RETURNING id",
        [tenant, system, instant],
      )
    )[0].id;
    await q.startTransaction();
    const visit = (
      await q.query(
        "INSERT INTO service_visit (tenant_id,location_id,customer_id,vehicle_id,customer_name_snapshot,plate_snapshot,odometer_km,complaint,status,created_at,created_by) VALUES ($1,$2,$3,$4,'A','A',0,'Issue','open',$6,$5) RETURNING id",
        [tenant, location, customer, vehicle, system, instant],
      )
    )[0].id;
    await q.query(
      "INSERT INTO visit_handover (tenant_id,visit_id,kind,person_name,person_phone,staff_user_id,created_at,created_by) VALUES ($1,$2,'dropoff','P','1',$3,$5,$4)",
      [tenant, visit, user, system, instant],
    );
    await q.commitTransaction();
    const grouped = await q.query(
      "SELECT subject_type,visit_id,location_id,request_id FROM audit_event WHERE visit_id=$1 ORDER BY id",
      [visit],
    );
    expect(
      grouped.map((e: { subject_type: string }) => e.subject_type),
    ).toEqual(["service_visit", "visit_handover"]);
    expect(
      grouped.every(
        (e: { visit_id: string; location_id: string; request_id: string }) =>
          e.visit_id === visit &&
          e.location_id === location &&
          e.request_id === req,
      ),
    ).toBe(true);
    const userEvent = (
      await q.query(
        "SELECT after_data FROM audit_event WHERE subject_type='app_user' AND subject_id=$1",
        [user],
      )
    )[0];
    expect(userEvent.after_data).not.toHaveProperty("password_hash");
    expect(userEvent.after_data.must_change_password).toBe(true);
    expect(userEvent.after_data.temp_password_expires_at).toMatch(
      /^2026-01-02/,
    );
    await q.startTransaction();
    await q.query(
      "UPDATE customer SET phone='rolled back',updated_at=$1,updated_by=$2 WHERE id=$3",
      [instant, system, customer],
    );
    await q.rollbackTransaction();
    expect(
      (
        await q.query(
          "SELECT count(*)::int AS n FROM audit_event WHERE subject_type='customer' AND subject_id=$1",
          [customer],
        )
      )[0].n,
    ).toBe(4);
    await expect(
      q.query("UPDATE audit_event SET action='x'"),
    ).rejects.toThrow();
    const missing = await q.query(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname=$1 AND c.relkind='r' AND c.relname NOT IN ('audit_event','migrations')
      AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid=c.oid AND t.tgname='audit_row_change' AND NOT t.tgisinternal)`,
      [schema],
    );
    expect(missing).toEqual([]);
  });
  it("audits support reads before releasing their result", async () => {
    const system = (
      await q.query("SELECT id FROM actor WHERE system_key='system'")
    )[0].id;
    const tenant = (await q.query("SELECT id FROM tenant WHERE name='A'"))[0]
      .id;
    await q.query("SELECT set_config('app.tenant_id',$1,false)", [tenant]);
    const admin = (
      await q.query(
        "INSERT INTO platform_admin (login_name,password_hash,status,created_at,created_by) VALUES ('admin','secret','active',$2,$1) RETURNING id",
        [system, instant],
      )
    )[0].id;
    const actor = (
      await q.query(
        "INSERT INTO actor (kind,platform_admin_id,created_at) VALUES ('platform_admin',$1,$2) RETURNING id",
        [admin, instant],
      )
    )[0].id;
    const session = (
      await q.query(
        "INSERT INTO support_session (tenant_id,platform_admin_id,reason,expires_at,created_at,created_by) VALUES ($1,$2,'diagnosis',now()+interval '1 hour',$4,$3) RETURNING id",
        [tenant, admin, system, instant],
      )
    )[0].id;
    expect(
      (
        await q.query(
          "SELECT support_session_id FROM audit_event WHERE subject_type='support_session' AND subject_id=$1",
          [session],
        )
      )[0].support_session_id,
    ).toBe(session);
    await expect(
      q.query("DELETE FROM support_session WHERE id=$1", [session]),
    ).rejects.toThrow();
    const credentials = { principal: "authorized" };
    const bound: SecurityAuditAuthorizer = {
      authorizeSupport: async (request) =>
        request.authorization === credentials &&
        request.actorId === actor &&
        request.sessionId === session,
      resolveAuthentication: async (request) =>
        request.authorization === credentials
          ? { actorId: actor, tenantId: null }
          : null,
    };
    const secured = new SecurityAudit(pool, bound);
    await expect(
      secured.readSupportTenant(session, system, req, credentials),
    ).rejects.toThrow("Support authorization required");
    await expect(
      secured.readSupportTenant("999999999", actor, req, credentials),
    ).rejects.toThrow("Support authorization required");
    await expect(
      secured.readSupportTenant(session, actor, req, {}),
    ).rejects.toThrow("Support authorization required");
    await expect(
      secured.recordAuthentication("auth.success", req, {}),
    ).rejects.toThrow("Security audit authorization required");
    const expiredSession = (
      await q.query(
        "INSERT INTO support_session (tenant_id,platform_admin_id,reason,expires_at,created_at,created_by) VALUES ($1,$2,'expiry',clock_timestamp()+interval '2 seconds',$4,$3) RETURNING id",
        [tenant, admin, system, instant],
      )
    )[0].id;
    const expiresAudit = new SecurityAudit(pool, {
      authorizeSupport: async () => true,
      resolveAuthentication: async () => null,
    });
    await q.startTransaction();
    await q.query("SELECT id FROM support_session WHERE id=$1 FOR UPDATE", [
      expiredSession,
    ]);
    const blocked = expect(
      expiresAudit.readSupportTenant(expiredSession, actor, req, credentials),
    ).rejects.toThrow("Support session unavailable");
    await q.query("SELECT pg_sleep(0.2)");
    const waiting = (
      await q.query(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%FROM support_session s%'",
      )
    )[0].n;
    await q.query("SELECT pg_sleep(2)");
    await q.commitTransaction();
    await blocked;
    expect(waiting).toBeGreaterThan(0);
    expect(
      (
        await q.query(
          "SELECT count(*)::int AS n FROM audit_event WHERE action='support.read' AND support_session_id=$1",
          [expiredSession],
        )
      )[0].n,
    ).toBe(0);
    const audit = new SecurityAudit(pool, {
      authorizeSupport: async () => true,
      resolveAuthentication: async () => ({ actorId: actor, tenantId: null }),
    });
    await expect(
      audit.readSupportTenant(session, actor, "invalid-uuid", {}),
    ).rejects.toThrow();
    expect(
      (
        await q.query(
          "SELECT count(*)::int AS n FROM audit_event WHERE action='support.read'",
        )
      )[0].n,
    ).toBe(0);
    expect(
      (await secured.readSupportTenant(session, actor, req, credentials)).id,
    ).toBe(tenant);
    expect(
      (
        await q.query(
          "SELECT count(*)::int AS n FROM audit_event WHERE action='support.read' AND support_session_id=$1",
          [session],
        )
      )[0].n,
    ).toBe(1);
    await secured.recordAuthentication("auth.success", req, credentials);
    expect(
      (
        await q.query(
          "SELECT count(*)::int AS n FROM audit_event WHERE action='auth.success' AND tenant_id IS NULL",
        )
      )[0].n,
    ).toBe(1);
  });
  it("records tenant role writes without granting direct audit mutations", async () => {
    const system = (
      await q.query("SELECT id FROM actor WHERE system_key='system'")
    )[0].id;
    const tenant = (await q.query("SELECT id FROM tenant WHERE name='A'"))[0]
      .id;
    const actor = (
      await q.query(
        "SELECT a.id,u.id AS user_id FROM actor a JOIN app_user u ON u.id=a.app_user_id WHERE u.login_name='user'",
      )
    )[0];
    const location = (
      await q.query("SELECT id FROM location WHERE tenant_id=$1 AND name='A'", [
        tenant,
      ])
    )[0].id;
    await q.query("SELECT set_config('app.tenant_id',$1,false)", [tenant]);
    const membership = (
      await q.query(
        "INSERT INTO tenant_membership (tenant_id,user_id,display_name,status,created_at,created_by) VALUES ($1,$2,'User','active',$4,$3) RETURNING id",
        [tenant, actor.user_id, system, instant],
      )
    )[0].id;
    await q.query(
      "INSERT INTO membership_location (tenant_id,membership_id,location_id,created_at,created_by) VALUES ($1,$2,$3,$5,$4)",
      [tenant, membership, location, system, instant],
    );
    const tenantRole = (
      await q.query(
        "INSERT INTO tenant_role (tenant_id,name,status,created_at,created_by) VALUES ($1,'Worker','active',$3,$2) RETURNING id",
        [tenant, system, instant],
      )
    )[0].id;
    await q.query("SELECT set_config('app.action','grant.assign',false)");
    const grant = (
      await q.query(
        "INSERT INTO membership_role (tenant_id,membership_id,role_id,created_at,created_by) VALUES ($1,$2,$3,$5,$4) RETURNING id",
        [tenant, membership, tenantRole, system, instant],
      )
    )[0].id;
    await q.query("SELECT set_config('app.action','grant.revoke',false)");
    await q.query(
      "UPDATE membership_role SET deleted_at=$1,deleted_by=$2,updated_at=$1,updated_by=$2 WHERE id=$3",
      [instant, system, grant],
    );
    await q.query("SELECT set_config('app.action','grant.regrant',false)");
    await q.query(
      "UPDATE membership_role SET deleted_at=NULL,deleted_by=NULL,updated_at=$1,updated_by=$2 WHERE id=$3",
      [instant, system, grant],
    );
    const grantEvents = await q.query(
      "SELECT action FROM audit_event WHERE subject_type='membership_role' AND subject_id=$1 ORDER BY id",
      [grant],
    );
    expect(
      grantEvents.map((event: { action: string }) => event.action),
    ).toEqual(["grant.assign", "grant.revoke", "grant.regrant"]);
    execFileSync(
      process.execPath,
      ["dist/adapters/persistence/provision-tenant-role.js"],
      {
        env: {
          ...process.env,
          DATABASE_URL: process.env.TEST_DATABASE_URL,
          PGOPTIONS: `-c search_path=${schema}`,
          TENANT_DB_ROLE: role,
          TENANT_DB_PASSWORD: "TestOnlyPassword1234",
        },
        stdio: "pipe",
      },
    );
    roleCreated = true;
    const connection = new URL(process.env.TEST_DATABASE_URL!);
    connection.username = role;
    connection.password = "TestOnlyPassword1234";
    tenantPool = new Pool({
      connectionString: connection.toString(),
      options: `-c search_path=${schema}`,
    });
    const actorName = actor.id as string;
    const metadata = {
      tenantId: tenant,
      actorId: actorName,
      requestId: req,
      write: { action: "customer.create", locationId: location },
    };
    await expect(
      withTenantTransaction(tenantPool, metadata, async (client) =>
        client.query(
          "INSERT INTO customer (tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','Wrong','Clock','1','active',$3,$2)",
          [tenant, actorName, instant],
        ),
      ),
    ).rejects.toThrow();
    const serverBefore = Date.now();
    const customer = await withTenantTransaction(
      tenantPool,
      metadata,
      async (client) =>
        (
          await client.query(
            "INSERT INTO customer (tenant_id,kind,first_name,last_name,phone,status,created_at,created_by) VALUES ($1,'person','Tenant','Writer','1','active',current_setting('app.event_time')::timestamptz,$2) RETURNING id",
            [tenant, actorName],
          )
        ).rows[0].id as string,
    );
    const serverAfter = Date.now();
    const events = await q.query(
      "SELECT created_by,tenant_id,action,created_at FROM audit_event WHERE subject_type='customer' AND subject_id=$1",
      [customer],
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      created_by: actorName,
      tenant_id: tenant,
      action: "customer.create",
    });
    const eventTime = (events[0].created_at as Date).getTime();
    expect(eventTime).toBeGreaterThanOrEqual(serverBefore);
    expect(eventTime).toBeLessThanOrEqual(serverAfter);
    expect(events[0].created_at.toISOString()).not.toBe(instant);
    const persisted = (
      await q.query("SELECT created_at FROM customer WHERE id=$1", [customer])
    )[0].created_at as Date;
    expect(persisted.getTime()).toBe(eventTime);
    await expect(
      tenantPool.query(
        "INSERT INTO audit_event (action,subject_type,subject_id,actor_name_snapshot,request_id,created_at,created_by) VALUES ('forged','actor',1,'x',$1,now(),1)",
        [req],
      ),
    ).rejects.toThrow();
    await expect(
      tenantPool.query("UPDATE audit_event SET action='forged'"),
    ).rejects.toThrow();
    const scopedAuth = new SecurityAudit(pool, {
      authorizeSupport: async () => false,
      resolveAuthentication: async () => ({
        actorId: actorName,
        tenantId: tenant,
      }),
    });
    await scopedAuth.recordAuthentication("auth.success", req, {});
    const tenantFailure = new SecurityAudit(pool, {
      authorizeSupport: async () => false,
      resolveAuthentication: async () => ({
        actorId: system,
        tenantId: tenant,
      }),
    });
    await tenantFailure.recordAuthentication("auth.failure", req, {});
    const globalFailure = new SecurityAudit(pool, {
      authorizeSupport: async () => false,
      resolveAuthentication: async () => ({ actorId: system, tenantId: null }),
    });
    await globalFailure.recordAuthentication("auth.failure", req, {});
    const otherTenant = (
      await q.query(
        "INSERT INTO tenant (name,status,default_locale,created_at,created_by) VALUES ('B','active','en',$2,$1) RETURNING id",
        [system, instant],
      )
    )[0].id;
    await q.query("SELECT set_config('app.tenant_id',$1,false)", [otherTenant]);
    const otherUser = (
      await q.query(
        "INSERT INTO app_user (login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ('other','hash',false,'active',$2,$1) RETURNING id",
        [system, instant],
      )
    )[0].id;
    const otherActor = (
      await q.query(
        "INSERT INTO actor (kind,app_user_id,created_at) VALUES ('tenant_user',$1,$2) RETURNING id",
        [otherUser, instant],
      )
    )[0].id;
    await q.query(
      "INSERT INTO tenant_membership (tenant_id,user_id,display_name,status,created_at,created_by) VALUES ($1,$2,'Other','active',$4,$3)",
      [otherTenant, otherUser, system, instant],
    );
    const crossScope = new SecurityAudit(pool, {
      authorizeSupport: async () => false,
      resolveAuthentication: async () => ({
        actorId: actorName,
        tenantId: otherTenant,
      }),
    });
    await expect(
      crossScope.recordAuthentication("auth.success", req, {}),
    ).rejects.toThrow("Authentication audit scope mismatch");
    const preselection = new SecurityAudit(pool, {
      authorizeSupport: async () => false,
      resolveAuthentication: async () => ({
        actorId: actorName,
        tenantId: null,
      }),
    });
    await preselection.recordAuthentication("auth.success", req, {});
    expect(
      (
        await q.query(
          "SELECT count(*)::int AS n FROM audit_event WHERE action='auth.success' AND tenant_id IS NULL AND created_by=$1",
          [actorName],
        )
      )[0].n,
    ).toBe(1);
    const visible = await withTenantTransaction(
      tenantPool,
      { tenantId: tenant, actorId: actorName, requestId: req },
      async (client) =>
        (
          await client.query(
            "SELECT action,created_by,tenant_id FROM audit_event WHERE action IN ('auth.success','auth.failure') ORDER BY id",
          )
        ).rows,
    );
    expect(visible).toEqual([
      { action: "auth.success", created_by: actorName, tenant_id: tenant },
      { action: "auth.failure", created_by: system, tenant_id: tenant },
    ]);
    const hidden = await withTenantTransaction(
      tenantPool,
      { tenantId: otherTenant, actorId: otherActor, requestId: req },
      async (client) =>
        (
          await client.query(
            "SELECT id FROM audit_event WHERE action IN ('auth.success','auth.failure')",
          )
        ).rowCount,
    );
    expect(hidden).toBe(0);
    const asset = await withTenantTransaction(
      tenantPool,
      { ...metadata, write: { action: "media.create", locationId: location } },
      async (client) =>
        (
          await client.query(
            "INSERT INTO media_asset (tenant_id,storage_key,mime_type,size_bytes,sha256,status,created_at,created_by) VALUES ($1,'opaque-key','image/png',1,'digest','active',current_setting('app.event_time')::timestamptz,$2) RETURNING id",
            [tenant, actorName],
          )
        ).rows[0].id as string,
    );
    const event = (
      await q.query(
        "SELECT after_data FROM audit_event WHERE subject_type='media_asset' AND subject_id=$1",
        [asset],
      )
    )[0];
    expect(event.after_data).not.toHaveProperty("storage_key");
  });
  it("rejects rollback that would disable audit capture", async () => {
    expect(() =>
      execFileSync(
        process.execPath,
        [
          "node_modules/typeorm/cli.js",
          "migration:revert",
          "-d",
          "dist/adapters/persistence/data-source.js",
        ],
        {
          env: {
            ...process.env,
            DATABASE_URL: process.env.TEST_DATABASE_URL,
            PGOPTIONS: `-c search_path=${schema}`,
          },
          stdio: "pipe",
        },
      ),
    ).toThrow();
    expect(
      (
        await q.query(
          "SELECT count(*)::int AS n FROM pg_trigger WHERE tgname='audit_row_change' AND tgrelid='customer'::regclass",
        )
      )[0].n,
    ).toBe(1);
  });
});
