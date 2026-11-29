import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { DataSource } from "typeorm";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";
import { runtimeEntities } from "../src/adapters/persistence/orm/runtime-entities";
import {
  readTenantSettings,
  updateTenantSettings,
  withOrmTenantTransaction,
} from "../src/adapters/persistence/orm/tenant-scope";
import { ScopedDataSource } from "../src/adapters/persistence/orm/runtime-sources";
import { ScopedRolesLocations } from "../src/adapters/persistence/tenant-administration/scoped-roles-locations";
import { StaffContextService } from "../src/application/staff-context/service";
import { tokenHash } from "../src/domain/staff-auth/password";

describe("tenant settings capabilities", () => {
  let f: TwoTenantFixture;
  let db: DataSource;
  let source: ScopedDataSource<"tenant">;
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

  it("limits access, validates input, checks versions and audits scoped updates", async () => {
    await expect(f.pool.query("SELECT * FROM tenant")).rejects.toThrow();
    const [publicGrant] = await f.owner.query(
      "SELECT has_function_privilege('public', $1, 'EXECUTE') AS allowed",
      [`${f.schema}.tenant_settings_read()`],
    );
    expect(publicGrant.allowed).toBe(false);
    const selection = {
      tenantId: f.a.id,
      actorId: f.a.actor,
      requestId: randomUUID(),
    };
    const read = () =>
      withOrmTenantTransaction(source, selection, readTenantSettings);
    expect(await read()).toMatchObject({
      id: f.a.id,
      name: "A",
      default_locale: "en",
      status: "active",
      version: "1",
    });
    const requestId = randomUUID();
    const updated = await withOrmTenantTransaction(
      source,
      {
        ...selection,
        requestId,
        write: { locationId: f.a.location, action: "tenant.settings.update" },
      },
      (manager) => updateTenantSettings(manager, "1", "New name", "tr"),
    );
    expect(updated).toMatchObject({
      id: f.a.id,
      name: "New name",
      default_locale: "tr",
      status: "active",
      version: "2",
    });
    const [event] = await f.owner.query(
      "SELECT tenant_id,subject_id,created_by,action,before_data,after_data FROM audit_event WHERE request_id=$1 AND subject_type='tenant'",
      [requestId],
    );
    expect(event).toMatchObject({
      tenant_id: f.a.id,
      subject_id: f.a.id,
      created_by: f.a.actor,
      action: "tenant.settings.update",
      before_data: { name: "A", default_locale: "en" },
      after_data: { name: "New name", default_locale: "tr" },
    });
    const stale = await withOrmTenantTransaction(
      source,
      {
        ...selection,
        requestId: randomUUID(),
        write: { locationId: f.a.location, action: "tenant.settings.update" },
      },
      (manager) => updateTenantSettings(manager, "1", "Stale", "es"),
    );
    expect(stale).toBeUndefined();
    await expect(
      withOrmTenantTransaction(
        source,
        {
          ...selection,
          requestId: randomUUID(),
          write: { locationId: f.a.location, action: "tenant.settings.update" },
        },
        (manager) => updateTenantSettings(manager, "2", "Invalid", "fr"),
      ),
    ).rejects.toThrow();
    await expect(
      withOrmTenantTransaction(
        source,
        { ...selection, actorId: f.a.readerActor, requestId: randomUUID() },
        readTenantSettings,
      ),
    ).rejects.toThrow();
    const other = await withOrmTenantTransaction(
      source,
      { tenantId: f.b.id, actorId: f.b.actor, requestId: randomUUID() },
      readTenantSettings,
    );
    expect(other).toMatchObject({ id: f.b.id, name: "B", version: "1" });
  });

  it("serializes competing versions and rolls back the row and audit together", async () => {
    const requestId = randomUUID();
    const update = (name: string, id: string) =>
      withOrmTenantTransaction(
        source,
        {
          tenantId: f.b.id,
          actorId: f.b.actor,
          requestId: id,
          write: { locationId: f.b.location, action: "tenant.settings.update" },
        },
        (manager) => updateTenantSettings(manager, "1", name, "es"),
      );
    const outcomes = await Promise.all([
      update("First", randomUUID()),
      update("Second", randomUUID()),
    ]);
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    const previous = outcomes.find(Boolean)!;
    await expect(
      withOrmTenantTransaction(
        source,
        {
          tenantId: f.b.id,
          actorId: f.b.actor,
          requestId,
          write: { locationId: f.b.location, action: "tenant.settings.update" },
        },
        async (manager) => {
          await updateTenantSettings(
            manager,
            previous.version,
            "Rolled back",
            "tr",
          );
          throw new Error("force rollback");
        },
      ),
    ).rejects.toThrow("force rollback");
    const actual = await withOrmTenantTransaction(
      source,
      { tenantId: f.b.id, actorId: f.b.actor, requestId: randomUUID() },
      readTenantSettings,
    );
    expect(actual).toEqual(previous);
    const events = await f.owner.query(
      "SELECT id FROM audit_event WHERE request_id=$1",
      [requestId],
    );
    expect(events).toHaveLength(0);
  });

  it("uses the staff session boundary for adapter reads and writes", async () => {
    const token = "A".repeat(43);
    await f.owner.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.tenant_id',$2,false),set_config('app.request_id',$3,false),set_config('app.event_time',$4,false),set_config('app.action','fixture',false)",
      [f.system, f.a.id, randomUUID(), new Date().toISOString()],
    );
    const [user] = await f.owner.query(
      "SELECT app_user_id FROM actor WHERE id=$1",
      [f.a.actor],
    );
    await f.owner.query(
      "INSERT INTO auth_session(user_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES($1,$2,$3,now()+interval '1 hour',now()+interval '1 day',now(),$4)",
      [user.app_user_id, "refresh-test-hash", tokenHash(token), f.system],
    );
    const context = {
      resolve: jest.fn().mockResolvedValue({
        tenantId: f.a.id,
        locationId: f.a.location,
        actorId: f.a.actor,
      }),
    } as unknown as StaffContextService;
    const adapter = new ScopedRolesLocations(context, source);
    const selected = {
      token,
      tenantId: f.a.id,
      locationId: f.a.location,
      requestId: randomUUID(),
    };
    const before = await adapter.settings(selected);
    expect(await adapter.effectivePermissions(selected)).toContain(
      "tenant.settings",
    );
    const after = await adapter.updateSettings(
      selected,
      before.version,
      "Adapter name",
      "es",
    );
    expect(after).toMatchObject({
      name: "Adapter name",
      defaultLocale: "es",
      status: "active",
    });
    await expect(
      adapter.updateSettings(selected, before.version, "Stale", "en"),
    ).rejects.toThrow();
    await f.owner.query(
      "UPDATE auth_session SET revoked_at=now(),updated_at=now(),updated_by=$1 WHERE access_token_hash=$2",
      [f.system, tokenHash(token)],
    );
    await expect(adapter.settings(selected)).rejects.toThrow();
    await expect(
      adapter.updateSettings(selected, after.version, "Denied", "en"),
    ).rejects.toThrow();
  });

  it("returns only the selected staff member's effective permissions", async () => {
    const token = "B".repeat(42) + "A";
    await f.owner.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.tenant_id',$2,false),set_config('app.request_id',$3,false),set_config('app.event_time',$4,false),set_config('app.action','fixture',false)",
      [f.system, f.a.id, randomUUID(), new Date().toISOString()],
    );
    const [user] = await f.owner.query(
      "SELECT app_user_id FROM actor WHERE id=$1",
      [f.a.readerActor],
    );
    await f.owner.query(
      "INSERT INTO auth_session(user_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES($1,$2,$3,now()+interval '1 hour',now()+interval '1 day',now(),$4)",
      [user.app_user_id, "reader-refresh-hash", tokenHash(token), f.system],
    );
    const context = {
      resolve: jest.fn().mockResolvedValue({
        tenantId: f.a.id,
        locationId: f.a.location,
        actorId: f.a.readerActor,
      }),
    } as unknown as StaffContextService;
    const adapter = new ScopedRolesLocations(context, source);
    const selected = {
      token,
      tenantId: f.a.id,
      locationId: f.a.location,
      requestId: randomUUID(),
    };
    expect(await adapter.effectivePermissions(selected)).toEqual([]);
    await expect(adapter.permissionCatalog(selected)).rejects.toThrow();
    await f.owner.query(
      "INSERT INTO role_permission(tenant_id,role_id,permission_key,created_at,created_by) VALUES($1,$2,'customer.read',now(),$3)",
      [f.a.id, f.a.customRole, f.system],
    );
    expect(await adapter.effectivePermissions(selected)).toEqual([
      "customer.read",
    ]);
  });
});
