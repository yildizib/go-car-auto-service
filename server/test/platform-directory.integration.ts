import { randomBytes, randomUUID } from "node:crypto";
import { newToken, hashToken } from "../src/domain/platform-auth/crypto";
import { hashPassword } from "../src/domain/staff-auth/password";
import {
  PlatformTenantConflict,
  PlatformTenantUnauthorized,
} from "../src/application/platform-tenants/service";
import { DEFAULT_ROLE_GRANTS } from "../src/domain/permissions/catalog";
import {
  createDirectorySource,
  ScopedDataSource,
} from "../src/adapters/persistence/orm/runtime-sources";
import { OrmPlatformDirectory } from "../src/adapters/persistence/platform-tenants/orm-platform-directory";
import { provisionDirectoryRole } from "../src/adapters/persistence/provision-directory-role";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

describe("restricted platform tenant directory", () => {
  const role = `ge106d_${randomBytes(6).toString("hex")}`;
  const password = "DirectoryOnlyPassword1234";
  const token = newToken();
  let f: TwoTenantFixture;
  let source: ScopedDataSource<"directory">;
  let session: string;
  let adminId: string;
  jest.setTimeout(60000);
  beforeAll(async () => {
    const base = process.env.TEST_DATABASE_URL;
    if (!base) throw new Error("TEST_DATABASE_URL required");
    f = await createTwoTenantFixture(base);
    const owner = new URL(base);
    owner.searchParams.set("options", `-c search_path=${f.schema}`);
    await provisionDirectoryRole(
      owner.toString(),
      role,
      password,
      ["tenant", "staff", "platform", "support", "worker"],
      [
        "tenant-pass",
        "staff-pass",
        "platform-pass",
        "support-pass",
        "worker-pass",
      ],
    );
    await f.owner.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.request_id',$2,false),set_config('app.event_time',$3,false),set_config('app.action','fixture',false),set_config('app.tenant_id','',false)",
      [f.system, randomUUID(), new Date().toISOString()],
    );
    const [admin] = await f.owner.query(
      "INSERT INTO platform_admin(login_name,password_hash,status,created_at,created_by) VALUES ('directory','hash','active',now(),$1) RETURNING id",
      [f.system],
    );
    adminId = admin.id as string;
    await f.owner.query(
      "INSERT INTO actor(kind,platform_admin_id,created_at) VALUES ('platform_admin',$1,now())",
      [admin.id],
    );
    [session] = (
      await f.owner.query(
        "INSERT INTO platform_session(platform_admin_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES($1,'directory-refresh',$2,clock_timestamp()+interval '1 hour',clock_timestamp()+interval '2 hours',now(),$3) RETURNING id",
        [admin.id, hashToken(token), f.system],
      )
    ).map((row: { id: string }) => row.id);
    const url = new URL(base);
    url.username = role;
    url.password = password;
    url.searchParams.set("options", `-c search_path=${f.schema}`);
    source = await createDirectorySource(url.toString(), role);
  });
  afterAll(async () => {
    if (source?.dataSource.isInitialized) await source.dataSource.destroy();
    if (f) {
      await f.owner.query(`DROP OWNED BY ${role}`);
      await f.owner.query(`DROP ROLE ${role}`);
      await f.cleanup();
    }
  });
  it("returns only summary fields through the verified source", async () => {
    const adapter = new OrmPlatformDirectory(source, role);
    const access = { token, requestId: randomUUID() };
    expect(await adapter.list(access, 1, 0)).toEqual([
      { id: f.a.id, name: "A", status: "active", defaultLocale: "en" },
    ]);
    expect(await adapter.detail(access, f.b.id)).toEqual({
      id: f.b.id,
      name: "B",
      status: "active",
      defaultLocale: "en",
    });
    expect(await adapter.detail(access, "999999")).toBeNull();
    await expect(
      source.dataSource.query("SELECT * FROM tenant"),
    ).rejects.toThrow();
    await expect(
      source.dataSource.query("SELECT * FROM platform_session"),
    ).rejects.toThrow();
    await expect(
      f.pool.query("SELECT * FROM platform_tenant_directory($1,NULL,1,0)", [
        token,
      ]),
    ).rejects.toThrow();
    await expect(
      new OrmPlatformDirectory(
        { role: "directory", dataSource: f.owner.connection },
        role,
      ).list(access, 1, 0),
    ).rejects.toBeInstanceOf(PlatformTenantUnauthorized);
    const [privileges] = await f.owner.query(
      "SELECT has_function_privilege('public',$1,'EXECUTE') AS public_execute, has_table_privilege($2,'tenant','SELECT') AS tenant_read",
      [
        `${f.schema}.platform_tenant_directory(text,bigint,integer,integer)`,
        role,
      ],
    );
    expect(privileges).toEqual({ public_execute: false, tenant_read: false });
  });
  it("creates a complete tenant and rolls back a duplicate login", async () => {
    const adapter = new OrmPlatformDirectory(source, role);
    const requestId = randomUUID();
    const hash = await hashPassword("test-temporary-password");
    const input = {
      name: "New tenant",
      defaultLocale: "tr" as const,
      locationName: "First location",
      adminLogin: "new-admin",
      adminName: "First admin",
      passwordHash: hash,
    };
    const tenant = await adapter.create({ token, requestId }, input);
    expect(tenant).toMatchObject({ name: "New tenant", defaultLocale: "tr" });
    const [created] = await f.owner.query(
      `SELECT u.password_hash,u.must_change_password,
       extract(epoch FROM (u.temp_password_expires_at-u.created_at)) AS expiry,
       (SELECT count(*)::int FROM tenant_role r WHERE r.tenant_id=$1) AS roles,
       (SELECT count(*)::int FROM membership_location ml WHERE ml.tenant_id=$1) AS locations
       FROM app_user u WHERE u.login_name=$2`,
      [tenant.id, input.adminLogin],
    );
    expect(created).toMatchObject({
      password_hash: hash,
      must_change_password: true,
      roles: 4,
      locations: 1,
    });
    expect(Number(created.expiry)).toBe(86400);
    const grants: {
      name: keyof typeof DEFAULT_ROLE_GRANTS;
      permission_key: string;
    }[] = await f.owner.query(
      `SELECT r.name,p.permission_key FROM tenant_role r
         JOIN role_permission p ON p.tenant_id=r.tenant_id AND p.role_id=r.id
         WHERE r.tenant_id=$1 ORDER BY r.name,p.permission_key`,
      [tenant.id],
    );
    for (const [name, keys] of Object.entries(DEFAULT_ROLE_GRANTS)) {
      expect(
        grants
          .filter((g) => g.name === name)
          .map((g) => g.permission_key)
          .sort(),
      ).toEqual([...keys].sort());
    }
    const audit = await f.owner.query(
      "SELECT after_data FROM audit_event WHERE request_id=$1",
      [requestId],
    );
    expect(audit.length).toBeGreaterThan(8);
    expect(JSON.stringify(audit)).not.toContain(hash);
    const duplicateRequest = randomUUID();
    await expect(
      adapter.create(
        { token, requestId: duplicateRequest },
        {
          ...input,
          name: "Must roll back",
        },
      ),
    ).rejects.toBeInstanceOf(PlatformTenantConflict);
    const rows = await f.owner.query(
      "SELECT id FROM tenant WHERE name='Must roll back'",
    );
    expect(rows).toHaveLength(0);
    expect(
      await f.owner.query("SELECT id FROM audit_event WHERE request_id=$1", [
        duplicateRequest,
      ]),
    ).toHaveLength(0);
  });
  it("denies invalid and revoked sessions", async () => {
    const adapter = new OrmPlatformDirectory(source, role);
    await expect(
      adapter.list({ token: newToken(), requestId: randomUUID() }, 25, 0),
    ).rejects.toBeInstanceOf(PlatformTenantUnauthorized);
    await f.owner.startTransaction();
    await f.owner.query(
      "SELECT id FROM platform_admin WHERE id=$1 FOR UPDATE",
      [adminId],
    );
    const waiting = adapter.list({ token, requestId: randomUUID() }, 25, 0);
    await f.owner.query(
      "UPDATE platform_session SET revoked_at=now(),updated_at=now(),updated_by=$1 WHERE id=$2",
      [f.system, session],
    );
    await f.owner.commitTransaction();
    await expect(waiting).rejects.toBeInstanceOf(PlatformTenantUnauthorized);
    await expect(
      adapter.list({ token, requestId: randomUUID() }, 25, 0),
    ).rejects.toBeInstanceOf(PlatformTenantUnauthorized);
    await expect(
      adapter.create(
        { token, requestId: randomUUID() },
        {
          name: "Denied tenant",
          defaultLocale: "en",
          locationName: "Denied location",
          adminLogin: "denied-admin",
          adminName: "Denied admin",
          passwordHash: await hashPassword("test-temporary-password"),
        },
      ),
    ).rejects.toBeInstanceOf(PlatformTenantUnauthorized);
    expect(
      await f.owner.query("SELECT id FROM tenant WHERE name='Denied tenant'"),
    ).toHaveLength(0);
  });
});
