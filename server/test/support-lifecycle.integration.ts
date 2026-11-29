import { randomBytes, randomUUID } from "node:crypto";
import { newToken, hashToken } from "../src/domain/platform-auth/crypto";
import {
  createSupportLifecycleSource,
  ScopedDataSource,
} from "../src/adapters/persistence/orm/runtime-sources";
import { provisionSupportLifecycleRole } from "../src/adapters/persistence/provision-support-lifecycle-role";
import { OrmSupportSessions } from "../src/adapters/persistence/support-sessions/orm-support-sessions";
import {
  SupportSessionConflict,
  SupportSessionUnauthorized,
} from "../src/ports/support-sessions";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

describe("restricted support lifecycle", () => {
  const role = `ge107_${randomBytes(6).toString("hex")}`;
  const password = "SupportLifecyclePassword123";
  const token = newToken();
  const other = newToken();
  let f: TwoTenantFixture;
  let source: ScopedDataSource<"supportLifecycle">;
  let adapter: OrmSupportSessions;
  jest.setTimeout(60000);
  beforeAll(async () => {
    const base = process.env.TEST_DATABASE_URL;
    if (!base) throw new Error("TEST_DATABASE_URL required");
    f = await createTwoTenantFixture(base);
    const owner = new URL(base);
    owner.searchParams.set("options", `-c search_path=${f.schema}`);
    await provisionSupportLifecycleRole(
      owner.toString(),
      role,
      password,
      ["tenant", "staff", "platform", "support", "directory", "worker"],
      [
        "tenant-pass",
        "staff-pass",
        "platform-pass",
        "support-pass",
        "directory-pass",
        "worker-pass",
      ],
    );
    await f.owner.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.request_id',$2,false),set_config('app.event_time',$3,false),set_config('app.action','fixture',false),set_config('app.tenant_id','',false)",
      [f.system, randomUUID(), new Date().toISOString()],
    );
    for (const [login, access] of [
      ["first", token],
      ["second", other],
    ]) {
      const [admin] = await f.owner.query(
        "INSERT INTO platform_admin(login_name,password_hash,status,created_at,created_by) VALUES ($1,'hash','active',now(),$2) RETURNING id",
        [login, f.system],
      );
      await f.owner.query(
        "INSERT INTO actor(kind,platform_admin_id,created_at) VALUES ('platform_admin',$1,now())",
        [admin.id],
      );
      await f.owner.query(
        "INSERT INTO platform_session(platform_admin_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES ($1,$2,$3,now()+interval '1 hour',now()+interval '2 hours',now(),$4)",
        [admin.id, `${login}-refresh`, hashToken(access), f.system],
      );
    }
    const url = new URL(owner);
    url.username = role;
    url.password = password;
    source = await createSupportLifecycleSource(url.toString(), role);
    adapter = new OrmSupportSessions(source, role);
  });
  afterAll(async () => {
    if (source?.dataSource.isInitialized) await source.dataSource.destroy();
    if (f) {
      await f.owner.query(`DROP OWNED BY ${role}`);
      await f.owner.query(`DROP ROLE ${role}`);
      await f.cleanup();
    }
  });
  it("opens, lists and ends only the caller's sessions with audit", async () => {
    const access = { token, requestId: randomUUID() };
    const opened = await adapter.open(access, {
      tenantId: f.a.id,
      reason: "Investigate",
      durationMinutes: 30,
    });
    expect(opened).toMatchObject({
      tenantId: f.a.id,
      reason: "Investigate",
      endedAt: null,
    });
    const [stored] = await f.owner.query(
      `SELECT to_char(expires_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS expiry
       FROM support_session WHERE id=$1`,
      [opened.id],
    );
    expect(opened.expiresAt).toBe(stored.expiry);
    expect(opened.expiresAt).toMatch(/\.\d{6}Z$/);
    expect(
      Date.parse(opened.expiresAt) - Date.parse(opened.createdAt),
    ).toBeGreaterThan(1790000);
    expect(
      await adapter.list(access, { tenantId: f.a.id, limit: 25, offset: 0 }),
    ).toEqual([opened]);
    expect(
      await adapter.list(access, { tenantId: f.b.id, limit: 25, offset: 0 }),
    ).toEqual([]);
    expect(
      await adapter.list(
        { token: other, requestId: randomUUID() },
        { limit: 25, offset: 0 },
      ),
    ).toEqual([]);
    expect(
      await adapter.end({ token: other, requestId: randomUUID() }, opened.id),
    ).toBeNull();
    const ended = await adapter.end(
      { token, requestId: randomUUID() },
      opened.id,
    );
    expect(ended?.endedAt).toMatch(/Z$/);
    await expect(adapter.end(access, opened.id)).rejects.toBeInstanceOf(
      SupportSessionConflict,
    );
    const events = await f.owner.query(
      "SELECT action FROM audit_event WHERE subject_type='support_session' AND subject_id=$1 ORDER BY id",
      [opened.id],
    );
    expect(events.map((event: { action: string }) => event.action)).toEqual([
      "support.open",
      "support.end",
    ]);
    await expect(
      source.dataSource.query("SELECT * FROM support_session"),
    ).rejects.toThrow();
    await expect(
      source.dataSource.query("SELECT * FROM tenant"),
    ).rejects.toThrow();
    const [privileges] = await f.owner.query(
      "SELECT has_function_privilege($1,$2,'EXECUTE') AS tenant_allowed,has_function_privilege('public',$2,'EXECUTE') AS public_allowed",
      [
        (await f.pool.query("SELECT current_user AS name")).rows[0].name,
        `${f.schema}.support_session_lifecycle(text,text,bigint,bigint,text,integer,integer,integer,uuid,timestamptz)`,
      ],
    );
    expect(privileges).toEqual({
      tenant_allowed: false,
      public_allowed: false,
    });
  });
  it("rejects invalid credentials and invalid durations", async () => {
    await expect(
      adapter.list(
        { token: newToken(), requestId: randomUUID() },
        { limit: 25, offset: 0 },
      ),
    ).rejects.toBeInstanceOf(SupportSessionUnauthorized);
    await expect(
      adapter.open(
        { token, requestId: randomUUID() },
        { tenantId: f.a.id, reason: " ", durationMinutes: 1 },
      ),
    ).rejects.toThrow();
    await expect(
      adapter.open(
        { token, requestId: randomUUID() },
        {
          tenantId: "9223372036854775807",
          reason: "Support",
          durationMinutes: 1,
        },
      ),
    ).rejects.toBeInstanceOf(SupportSessionConflict);
    await expect(
      adapter.open(
        { token, requestId: randomUUID() },
        { tenantId: f.a.id, reason: "Support", durationMinutes: 61 },
      ),
    ).rejects.toThrow();
  });
  it("does not end an expired session", async () => {
    const access = { token, requestId: randomUUID() };
    const opened = await adapter.open(access, {
      tenantId: f.b.id,
      reason: "Expiry check",
      durationMinutes: 1,
    });
    const time = new Date().toISOString();
    await f.owner.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.request_id',$2,false),set_config('app.event_time',$3,false),set_config('app.action','fixture.expire',false),set_config('app.tenant_id',$4,false)",
      [f.system, randomUUID(), time, f.b.id],
    );
    await f.owner.query(
      "UPDATE support_session SET expires_at=clock_timestamp()-interval '1 second',updated_at=$1,updated_by=$2 WHERE id=$3",
      [time, f.system, opened.id],
    );
    await expect(adapter.end(access, opened.id)).rejects.toBeInstanceOf(
      SupportSessionConflict,
    );
    expect(
      (
        await adapter.list(access, { tenantId: f.b.id, limit: 25, offset: 0 })
      )[0].endedAt,
    ).toBeNull();
  });
});
