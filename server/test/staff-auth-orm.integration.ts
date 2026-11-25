import "reflect-metadata";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { Pool } from "pg";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { configureApp } from "../src/app";
import { StaffAuthModule } from "../src/adapters/http/staff-auth/module";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";
import { tokenHash, hashPassword } from "../src/domain/staff-auth/password";
import { PgStaffAuthStore } from "../src/adapters/persistence/staff-auth/store";
import { StaffAuthService } from "../src/application/staff-auth/service";
import { DataSource } from "typeorm";
import { ActorEntity } from "../src/adapters/persistence/orm/actor.entity";
import { AppUserEntity } from "../src/adapters/persistence/orm/app-user.entity";
import { AuthSessionEntity } from "../src/adapters/persistence/orm/auth-session.entity";
import {
  OrmStaffAuthStore,
  OrmStaffAuthAudit,
} from "../src/adapters/persistence/staff-auth/orm-store";

describe("staff auth with a dedicated nonowner database role", () => {
  let f: TwoTenantFixture;
  let staffPool: Pool;
  let service: StaffAuthService;
  let orm: DataSource;
  const statements: string[] = [];
  const role = `staff_${randomBytes(8).toString("hex")}`;
  let roleCreated = false;
  const password = "ExamplePassword123!";
  const replacement = "NewExamplePassword123!";
  jest.setTimeout(120000);
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url) throw new Error("TEST_DATABASE_URL is required");
    f = await createTwoTenantFixture(url);
    const env = {
      ...process.env,
      DATABASE_URL: url,
      PGOPTIONS: `-c search_path=${f.schema}`,
      STAFF_AUTH_DB_ROLE: role,
      STAFF_AUTH_DB_PASSWORD: "StaffTestPassword1234",
      TENANT_DB_PASSWORD: "TenantTestPassword1234",
    };
    execFileSync(
      process.execPath,
      ["dist/adapters/persistence/staff-auth/provision-staff-role.js"],
      { env, stdio: "pipe" },
    );
    roleCreated = true;
    execFileSync(
      process.execPath,
      ["dist/adapters/persistence/staff-auth/provision-staff-role.js"],
      { env, stdio: "pipe" },
    );
    const connection = new URL(url);
    connection.username = role;
    connection.password = "StaffTestPassword1234";
    staffPool = new Pool({
      connectionString: connection.toString(),
      options: `-c search_path=${f.schema}`,
      max: 4,
    });
    orm = new DataSource({
      type: "postgres",
      url: connection.toString(),
      entities: [ActorEntity, AppUserEntity, AuthSessionEntity],
      logging: ["query"],
      logger: {
        logQuery: (query: string) => {
          statements.push(query);
        },
        logQueryError: () => {},
        logQuerySlow: () => {},
        logSchemaBuild: () => {},
        logMigration: () => {},
        log: () => {},
      },
      synchronize: false,
      migrationsRun: false,
      extra: { max: 4, options: `-c search_path=${f.schema}` },
    });
    await orm.initialize();
    const source = { role: "staff" as const, dataSource: orm };
    service = new StaffAuthService(
      new OrmStaffAuthStore(source, role),
      new OrmStaffAuthAudit(source, role, f.system),
    );
    await f.owner.query(
      "SELECT set_config('app.tenant_id',$1,false),set_config('app.actor_id',$2,false),set_config('app.request_id',$3,false),set_config('app.event_time',$4,false),set_config('app.action','fixture',false)",
      [f.a.id, f.system, randomUUID(), new Date().toISOString()],
    );
    await f.owner.query(
      "UPDATE app_user SET password_hash=$1,must_change_password=true,temp_password_expires_at=now()+interval '1 hour',updated_at=now(),updated_by=$2 WHERE login_name='fixture-A'",
      [await hashPassword(password), f.system],
    );
  });
  afterAll(async () => {
    if (orm?.isInitialized) await orm.destroy();
    if (staffPool) await staffPool.end();
    if (f) {
      if (roleCreated) {
        await f.owner.query(`DROP OWNED BY ${role}`);
        await f.owner.query(`DROP ROLE ${role}`);
      }
      await f.cleanup();
    }
  });
  it("refuses to take over an unrelated existing database role", async () => {
    const unmanaged = `unmanaged_${randomBytes(8).toString("hex")}`;
    await f.owner.query(
      `CREATE ROLE ${unmanaged} LOGIN PASSWORD 'UnmanagedPassword1234'`,
    );
    try {
      expect(() =>
        execFileSync(
          process.execPath,
          ["dist/adapters/persistence/staff-auth/provision-staff-role.js"],
          {
            env: {
              ...process.env,
              DATABASE_URL: process.env.TEST_DATABASE_URL,
              PGOPTIONS: `-c search_path=${f.schema}`,
              STAFF_AUTH_DB_ROLE: unmanaged,
              STAFF_AUTH_DB_PASSWORD: "ReplacementPassword1234",
              TENANT_DB_PASSWORD: "TenantTestPassword1234",
            },
            stdio: "pipe",
          },
        ),
      ).toThrow();
      const result = await f.owner.query(
        "SELECT shobj_description(oid,'pg_authid') AS marker FROM pg_roles WHERE rolname=$1",
        [unmanaged],
      );
      expect(result[0].marker).toBeNull();
    } finally {
      await f.owner.query(`DROP ROLE ${unmanaged}`);
    }
  });
  it("does not let the staff audit function write platform or tenant-scoped events", async () => {
    await f.owner.startTransaction();
    let platformActor: string;
    try {
      await f.owner.query("SELECT set_config('app.tenant_id','',true)");
      const platform = (
        await f.owner.query(
          "INSERT INTO platform_admin (login_name,password_hash,status,created_at,created_by) VALUES ($1,'test-hash','active',now(),$2) RETURNING id",
          [`platform-audit-${randomBytes(8).toString("hex")}`, f.system],
        )
      )[0].id as string;
      platformActor = (
        await f.owner.query(
          "INSERT INTO actor (kind,platform_admin_id,created_at) VALUES ('platform_admin',$1,now()) RETURNING id",
          [platform],
        )
      )[0].id as string;
      await f.owner.commitTransaction();
    } catch (error) {
      await f.owner.rollbackTransaction();
      throw error;
    }
    const client = await staffPool.connect();
    try {
      for (const [actor, tenant] of [
        [platformActor, null],
        [f.a.actor, f.a.id],
      ]) {
        await client.query("BEGIN");
        await client.query("SELECT set_config('app.event_time',$1,true)", [
          new Date().toISOString(),
        ]);
        await expect(
          client.query(
            "SELECT record_authentication_event($1,$2,'auth.success',$3)",
            [actor, tenant, randomUUID()],
          ),
        ).rejects.toThrow();
        await client.query("ROLLBACK");
      }
    } finally {
      client.release(true);
    }
  });
  it("restricts the role and enforces expiration, first change, rotation and revocation", async () => {
    const privilege = (
      await staffPool.query(
        "SELECT r.rolsuper,r.rolbypassrls,r.rolcreaterole,has_schema_privilege(current_user,current_schema(),'CREATE') AS schema_create FROM pg_roles r WHERE r.rolname=current_user",
      )
    ).rows[0];
    expect(privilege).toEqual({
      rolsuper: false,
      rolbypassrls: false,
      rolcreaterole: false,
      schema_create: false,
    });
    for (const table of [
      "platform_admin",
      "support_session",
      "customer",
      "tenant_membership",
      "audit_event",
    ])
      await expect(staffPool.query(`SELECT * FROM ${table}`)).rejects.toThrow();
    await expect(
      staffPool.query("SELECT staff_has_active_membership('1')"),
    ).resolves.toBeDefined();
    await expect(
      service.signIn("missing", password, randomUUID()),
    ).rejects.toMatchObject({ kind: "invalid" });
    await f.owner.query(
      "UPDATE app_user SET temp_password_expires_at=now()-interval '1 second',updated_at=now(),updated_by=$1 WHERE login_name='fixture-A'",
      [f.system],
    );
    await expect(
      service.signIn("fixture-A", password, randomUUID()),
    ).rejects.toMatchObject({ kind: "expired" });
    await f.owner.query(
      "UPDATE app_user SET temp_password_expires_at=now()+interval '1 hour',updated_at=now(),updated_by=$1 WHERE login_name='fixture-A'",
      [f.system],
    );
    expect(
      (
        await staffPool.query(
          "SELECT id FROM actor WHERE kind='system' AND system_key='system'",
        )
      ).rows[0].id,
    ).toBe(f.system);
    const auditBefore = (
      await f.owner.query("SELECT count(*)::int AS n FROM auth_session")
    )[0].n;
    await f.owner.query(
      `REVOKE EXECUTE ON FUNCTION record_authentication_event(bigint,bigint,text,uuid) FROM ${role}`,
    );
    try {
      await expect(
        service.signIn("fixture-A", password, randomUUID()),
      ).rejects.toThrow();
    } finally {
      await f.owner.query(
        `GRANT EXECUTE ON FUNCTION record_authentication_event(bigint,bigint,text,uuid) TO ${role}`,
      );
    }
    expect(
      (await f.owner.query("SELECT count(*)::int AS n FROM auth_session"))[0].n,
    ).toBe(auditBefore);
    const first = await service.signIn("fixture-A", password, randomUUID());
    const secondTemporary = await service.signIn(
      "fixture-A",
      password,
      randomUUID(),
    );
    expect(first.mustChangePassword).toBe(true);
    expect(first.accessToken).not.toBe(first.refreshToken);
    await expect(service.current(first.accessToken)).rejects.toMatchObject({
      kind: "change_required",
    });
    await expect(
      service.current(first.accessToken, false),
    ).resolves.toMatchObject({ mustChangePassword: true });
    await expect(
      service.current(first.refreshToken, false),
    ).rejects.toMatchObject({ kind: "invalid" });
    const rotations = await Promise.allSettled([
      service.refresh(first.refreshToken, randomUUID()),
      service.refresh(first.refreshToken, randomUUID()),
    ]);
    expect(rotations.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(rotations.filter((x) => x.status === "rejected")).toHaveLength(1);
    const rotated = (
      rotations.find((x) => x.status === "fulfilled") as PromiseFulfilledResult<
        Awaited<ReturnType<typeof service.refresh>>
      >
    ).value;
    await expect(
      service.current(first.accessToken, false),
    ).rejects.toMatchObject({ kind: "invalid" });
    const changed = await service.changePassword(
      rotated.accessToken,
      replacement,
      randomUUID(),
    );
    expect(changed.mustChangePassword).toBe(false);
    await expect(
      service.current(secondTemporary.accessToken, false),
    ).rejects.toMatchObject({ kind: "invalid" });
    await expect(
      service.refresh(secondTemporary.refreshToken, randomUUID()),
    ).rejects.toMatchObject({ kind: "invalid" });
    await expect(
      service.refresh(rotated.refreshToken, randomUUID()),
    ).rejects.toMatchObject({ kind: "invalid" });
    await expect(service.current(changed.accessToken)).resolves.toMatchObject({
      mustChangePassword: false,
    });
    await expect(
      service.signIn("fixture-A", password, randomUUID()),
    ).rejects.toMatchObject({ kind: "invalid" });
    const newSession = await service.signIn(
      "fixture-A",
      replacement,
      randomUUID(),
    );
    const race = await Promise.allSettled([
      service.refresh(newSession.refreshToken, randomUUID()),
      service.signOut(newSession.accessToken, randomUUID()),
    ]);
    expect(race.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(race.filter((x) => x.status === "rejected")).toHaveLength(1);
    await service.signOut(changed.accessToken, randomUUID());
    await expect(service.current(changed.accessToken)).rejects.toMatchObject({
      kind: "invalid",
    });
    await f.owner.query(
      "UPDATE app_user SET status='inactive',password_hash=$2,updated_at=now(),updated_by=$1 WHERE login_name='reader-A'",
      [f.system, await hashPassword(replacement)],
    );
    await expect(
      service.signIn("reader-A", replacement, randomUUID()),
    ).rejects.toMatchObject({ kind: "invalid" });
    const leaked = await f.owner.query(
      "SELECT before_data::text AS old,after_data::text AS new FROM audit_event WHERE subject_type IN ('app_user','auth_session')",
    );
    for (const row of leaked) {
      expect(JSON.stringify(row)).not.toContain("password_hash");
      expect(JSON.stringify(row)).not.toContain("token_hash");
      expect(JSON.stringify(row)).not.toContain(password);
      expect(JSON.stringify(row)).not.toContain(first.refreshToken);
    }
    const events = await f.owner.query(
      "SELECT action,tenant_id,created_by FROM audit_event WHERE action IN ('auth.success','auth.failure')",
    );
    expect(
      events.some(
        (row: {
          action: string;
          tenant_id: string | null;
          created_by: string;
        }) =>
          row.action === "auth.success" &&
          row.tenant_id === null &&
          row.created_by === f.a.actor,
      ),
    ).toBe(true);
  });
  it("emits exact lock targets and rejects a mismatched role or escaped transaction", async () => {
    expect(statements.some((sql) => /FOR UPDATE OF u(?:\s|$)/i.test(sql))).toBe(
      true,
    );
    expect(
      statements.some((sql) => /FOR UPDATE OF s, u(?:\s|$)/i.test(sql)),
    ).toBe(true);
    const source = { role: "staff" as const, dataSource: orm };
    await expect(
      new OrmStaffAuthStore(source, "incorrect-role").transaction(
        async () => 1,
      ),
    ).rejects.toThrow("Unsafe staff database role");
    let escaped!: Parameters<
      Parameters<OrmStaffAuthStore["transaction"]>[0]
    >[0];
    await new OrmStaffAuthStore(source, role).transaction(async (tx) => {
      escaped = tx;
    });
    await expect(escaped.userByLogin("fixture-A")).rejects.toThrow(
      "active staff transaction",
    );
  });
  it("rejects overprivileged and owner roles and rolls back session writes", async () => {
    const store = new OrmStaffAuthStore(
      { role: "staff", dataSource: orm },
      role,
    );
    await f.owner.query(`GRANT SELECT (created_at) ON app_user TO ${role}`);
    try {
      await expect(store.transaction(async () => 1)).rejects.toThrow(
        "Unsafe staff database column privileges",
      );
    } finally {
      await f.owner.query(
        `REVOKE SELECT (created_at) ON app_user FROM ${role}`,
      );
    }
    const owner = new DataSource({
      type: "postgres",
      url: process.env.TEST_DATABASE_URL,
      entities: [ActorEntity, AppUserEntity, AuthSessionEntity],
      extra: { options: `-c search_path=${f.schema}` },
    });
    await owner.initialize();
    try {
      await expect(
        new OrmStaffAuthStore(
          { role: "staff", dataSource: owner },
          new URL(process.env.TEST_DATABASE_URL!).username,
        ).transaction(async () => 1),
      ).rejects.toThrow("Unsafe staff database role");
    } finally {
      await owner.destroy();
    }
    const count = (
      await f.owner.query("SELECT count(*)::int AS n FROM auth_session")
    )[0].n;
    await expect(
      store.transaction(async (tx) => {
        const user = await tx.userByLogin("fixture-A");
        await tx.context(
          user!.actorId,
          randomUUID(),
          "auth.session.create",
          new Date(),
        );
        await tx.createSession(
          user!.id,
          `access-${randomUUID()}`,
          `refresh-${randomUUID()}`,
          new Date(Date.now() + 60000),
          new Date(Date.now() + 60000),
          user!.actorId,
          new Date(),
        );
        throw new Error("abort created session");
      }),
    ).rejects.toThrow("abort created session");
    expect(
      (await f.owner.query("SELECT count(*)::int AS n FROM auth_session"))[0].n,
    ).toBe(count);
  });
  it("rejects extra SECURITY DEFINER overloads even with an allowed name", async () => {
    await f.owner.query(
      "CREATE FUNCTION staff_has_active_membership(text) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS 'SELECT true'",
    );
    await f.owner.query(
      "REVOKE ALL ON FUNCTION staff_has_active_membership(text) FROM PUBLIC",
    );
    await f.owner.query(
      `GRANT EXECUTE ON FUNCTION staff_has_active_membership(text) TO ${role}`,
    );
    try {
      await expect(
        new OrmStaffAuthStore(
          { role: "staff", dataSource: orm },
          role,
        ).transaction(async () => 1),
      ).rejects.toThrow("Unsafe staff database function privileges");
    } finally {
      await f.owner.query(
        `REVOKE EXECUTE ON FUNCTION staff_has_active_membership(text) FROM ${role}`,
      );
      await f.owner.query("DROP FUNCTION staff_has_active_membership(text)");
    }
  });

  it("rechecks membership revoked while either user or session lock is held in both stores", async () => {
    const login = `race-${randomUUID()}`;
    const [account] = await f.owner.query(
      "INSERT INTO app_user(login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ($1,'hash',false,'active',now(),$2) RETURNING id",
      [login, f.system],
    );
    await f.owner.query(
      "INSERT INTO actor(kind,app_user_id,created_at) VALUES ('tenant_user',$1,now())",
      [account.id],
    );
    const [membership] = await f.owner.query(
      "INSERT INTO tenant_membership(tenant_id,user_id,display_name,status,created_at,created_by) VALUES ($1,$2,'race','active',now(),$3) RETURNING id",
      [f.a.id, account.id, f.system],
    );
    const hash = `refresh-${randomUUID()}`;
    const [session] = await f.owner.query(
      "INSERT INTO auth_session(user_id,refresh_token_hash,expires_at,created_at,created_by) VALUES ($1,$2,now()+interval '1 hour',now(),$3) RETURNING id",
      [account.id, hash, f.system],
    );
    const stores = [
      new PgStaffAuthStore(staffPool),
      new OrmStaffAuthStore({ role: "staff", dataSource: orm }, role),
    ];
    for (const store of stores) {
      for (const kind of ["user", "session"] as const) {
        await f.owner.startTransaction();
        try {
          await f.owner.query(
            kind === "user"
              ? "SELECT id FROM app_user WHERE id=$1 FOR UPDATE"
              : "SELECT id FROM auth_session WHERE id=$1 FOR UPDATE",
            [kind === "user" ? account.id : session.id],
          );
          const pending = store.transaction(
            async (tx) =>
              (kind === "user"
                ? await tx.userByLogin(login)
                : await tx.sessionByHash("refresh", hash)) !== null,
          );
          let waiting = false;
          for (let attempt = 0; attempt < 80 && !waiting; attempt++) {
            await f.owner.query("SELECT pg_stat_clear_snapshot()");
            const [state] = await f.owner.query(
              "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query ILIKE '%FOR UPDATE OF%' AND pid<>pg_backend_pid()) AS waiting",
            );
            waiting = state.waiting;
            if (!waiting)
              await new Promise((resolve) => setTimeout(resolve, 25));
          }
          expect(waiting).toBe(true);
          await f.owner.query(
            "UPDATE tenant_membership SET status='inactive',updated_at=now(),updated_by=$2 WHERE id=$1",
            [membership.id, f.system],
          );
          await f.owner.commitTransaction();
          expect(await pending).toBe(false);
        } finally {
          if (f.owner.isTransactionActive) await f.owner.rollbackTransaction();
          await f.owner.query(
            "UPDATE tenant_membership SET status='active',updated_at=now(),updated_by=$2 WHERE id=$1",
            [membership.id, f.system],
          );
        }
      }
    }
  });

  it("rejects a valid password for an identity without active membership", async () => {
    const name = `unassigned-${randomUUID()}`;
    const [account] = await f.owner.query(
      "INSERT INTO app_user(login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ($1,$2,false,'active',now(),$3) RETURNING id",
      [name, await hashPassword(replacement), f.system],
    );
    await f.owner.query(
      "INSERT INTO actor(kind,app_user_id,created_at) VALUES ('tenant_user',$1,now())",
      [account.id],
    );
    await expect(
      service.signIn(name, replacement, randomUUID()),
    ).rejects.toMatchObject({ kind: "invalid" });
  });
  it("records unknown and verified failed sign-ins under their correct global actors", async () => {
    const unknownRequest = randomUUID();
    await expect(
      service.signIn("missing-account", replacement, unknownRequest),
    ).rejects.toMatchObject({ kind: "invalid" });
    await f.owner.query(
      "UPDATE app_user SET must_change_password=true,temp_password_expires_at=now()-interval '1 second',updated_at=now(),updated_by=$1 WHERE login_name='fixture-A'",
      [f.system],
    );
    const verifiedRequest = randomUUID();
    try {
      await expect(
        service.signIn("fixture-A", replacement, verifiedRequest),
      ).rejects.toMatchObject({ kind: "expired" });
    } finally {
      await f.owner.query(
        "UPDATE app_user SET must_change_password=false,temp_password_expires_at=NULL,updated_at=now(),updated_by=$1 WHERE login_name='fixture-A'",
        [f.system],
      );
    }
    const events = await f.owner.query(
      "SELECT request_id,created_by,tenant_id FROM audit_event WHERE action='auth.failure' AND request_id=ANY($1::uuid[])",
      [[unknownRequest, verifiedRequest]],
    );
    expect(events).toEqual(
      expect.arrayContaining([
        { request_id: unknownRequest, created_by: f.system, tenant_id: null },
        { request_id: verifiedRequest, created_by: f.a.actor, tenant_id: null },
      ]),
    );
    expect(events).toHaveLength(2);
  });
  it("cleans the same pooled connection after success and rollback", async () => {
    const single = new DataSource({
      ...orm.options,
      extra: { max: 1, options: `-c search_path=${f.schema}` },
    });
    await single.initialize();
    try {
      const runner = single.createQueryRunner();
      await runner.connect();
      const [{ pid }] = await runner.query("SELECT pg_backend_pid() AS pid");
      await runner.query("SELECT set_config('app.actor_id','999',false)");
      await runner.release();
      const store = new OrmStaffAuthStore(
        { role: "staff", dataSource: single },
        role,
      );
      await store.transaction(async (tx) => {
        await tx.userByLogin("fixture-A");
      });
      const check = single.createQueryRunner();
      await check.connect();
      expect(
        (
          await check.query(
            "SELECT pg_backend_pid() AS pid, current_setting('app.actor_id',true) AS actor",
          )
        )[0],
      ).toEqual({ pid, actor: "" });
      await check.release();
      await expect(
        store.transaction(async (tx) => {
          await tx.context(f.a.actor, randomUUID(), "test", new Date());
          throw new Error("rollback probe");
        }),
      ).rejects.toThrow("rollback probe");
      const afterRollback = single.createQueryRunner();
      await afterRollback.connect();
      expect(
        (
          await afterRollback.query(
            "SELECT pg_backend_pid() AS pid, current_setting('app.actor_id',true) AS actor",
          )
        )[0],
      ).toEqual({ pid, actor: "" });
      await afterRollback.release();
    } finally {
      await single.destroy();
    }
  });
  it("rechecks session expiry after waiting for its row lock and preserves large identifiers", async () => {
    await f.owner.query(
      "SELECT setval(pg_get_serial_sequence('auth_session','id'),$1::bigint,false)",
      ["9007199254740993"],
    );
    const signedIn = await service.signIn(
      "fixture-A",
      replacement,
      randomUUID(),
    );
    const session = (
      await f.owner.query(
        "SELECT id FROM auth_session WHERE refresh_token_hash=$1",
        [tokenHash(signedIn.refreshToken)],
      )
    )[0];
    expect(session.id).toBe("9007199254740993");
    await f.owner.startTransaction();
    try {
      await f.owner.query(
        "SELECT id FROM auth_session WHERE id=$1 FOR UPDATE",
        [session.id],
      );
      const pending = service.refresh(signedIn.refreshToken, randomUUID());
      let waiting = false;
      for (let attempt = 0; attempt < 80 && !waiting; attempt++) {
        await f.owner.query("SELECT pg_stat_clear_snapshot()");
        const [row] = await f.owner.query(
          "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query ILIKE '%FOR UPDATE OF%' AND pid<>pg_backend_pid()) AS waiting",
        );
        waiting = row.waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 25));
      }
      expect(waiting).toBe(true);
      await f.owner.query(
        "UPDATE auth_session SET expires_at=now()-interval '1 second',updated_at=now(),updated_by=$2 WHERE id=$1",
        [session.id, f.system],
      );
      await f.owner.commitTransaction();
      await expect(pending).rejects.toMatchObject({ kind: "invalid" });
    } finally {
      if (f.owner.isTransactionActive) await f.owner.rollbackTransaction();
    }
  });
  it("exposes documented and audited HTTP session operations", async () => {
    const module = await Test.createTestingModule({
      imports: [StaffAuthModule.register(service)],
    }).compile();
    const app = module.createNestApplication();
    configureApp(app);
    await app.init();
    try {
      const doc = (
        await request(app.getHttpServer())
          .get("/api/v1/openapi.json")
          .expect(200)
      ).body;
      for (const route of [
        "sign-in",
        "refresh",
        "password",
        "sign-out",
        "current",
      ])
        expect(doc.paths[`/api/v1/staff/sessions/${route}`]).toBeDefined();
      const before = (
        await f.owner.query(
          "SELECT count(*)::int AS n FROM audit_event WHERE action='auth.failure'",
        )
      )[0].n;
      const malformed = await request(app.getHttpServer())
        .post("/api/v1/staff/sessions/sign-in")
        .send({ loginName: "fixture-A", password: "x", created_by: "1" })
        .expect(400);
      expect(malformed.body.requestId).toBe(malformed.headers["x-request-id"]);
      expect(malformed.headers["cache-control"]).toBe("no-store");
      expect(
        (
          await f.owner.query(
            "SELECT count(*)::int AS n FROM audit_event WHERE action='auth.failure'",
          )
        )[0].n,
      ).toBe(before + 1);
      await f.owner.query(
        `REVOKE EXECUTE ON FUNCTION record_authentication_event(bigint,bigint,text,uuid) FROM ${role}`,
      );
      try {
        const denied = await request(app.getHttpServer())
          .post("/api/v1/staff/sessions/sign-in")
          .send({ loginName: "fixture-A", password: "x" })
          .expect(503);
        expect(denied.body.message).toBe("Service unavailable");
        expect(denied.body.requestId).toBe(denied.headers["x-request-id"]);
      } finally {
        await f.owner.query(
          `GRANT EXECUTE ON FUNCTION record_authentication_event(bigint,bigint,text,uuid) TO ${role}`,
        );
      }
      await request(app.getHttpServer())
        .post("/api/v1/staff/sessions/sign-in")
        .send({ loginName: "unknown", password: "ExamplePassword123!" })
        .expect(401);
      expect(
        (
          await f.owner.query(
            "SELECT count(*)::int AS n FROM audit_event WHERE action='auth.failure'",
          )
        )[0].n,
      ).toBe(before + 2);
      const signIn = await request(app.getHttpServer())
        .post("/api/v1/staff/sessions/sign-in")
        .send({ loginName: "fixture-A", password: replacement })
        .expect(200);
      expect(signIn.headers["cache-control"]).toBe("no-store");
      const access = signIn.body.accessToken as string,
        refresh = signIn.body.refreshToken as string;
      expect(access).not.toEqual(refresh);
      await request(app.getHttpServer())
        .get("/api/v1/staff/sessions/current")
        .expect(401);
      await request(app.getHttpServer())
        .get("/api/v1/staff/sessions/current")
        .set("authorization", `Bearer ${access}`)
        .expect(200);
      const rotated = await request(app.getHttpServer())
        .post("/api/v1/staff/sessions/refresh")
        .send({ refreshToken: refresh })
        .expect(200);
      await request(app.getHttpServer())
        .post("/api/v1/staff/sessions/refresh")
        .send({ refreshToken: refresh })
        .expect(401);
      await request(app.getHttpServer())
        .post("/api/v1/staff/sessions/sign-out")
        .set("authorization", `Bearer ${rotated.body.accessToken}`)
        .expect(200);
      await request(app.getHttpServer())
        .get("/api/v1/staff/sessions/current")
        .set("authorization", `Bearer ${rotated.body.accessToken}`)
        .expect(401);
      expect(
        JSON.stringify(
          await f.owner.query(
            "SELECT before_data,after_data FROM audit_event WHERE subject_type IN ('app_user','auth_session')",
          ),
        ),
      ).not.toContain(refresh);
    } finally {
      await app.close();
    }
  });
});
