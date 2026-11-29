import { randomBytes, randomUUID } from "node:crypto";
import { Pool, PoolClient } from "pg";
import { execFileSync } from "node:child_process";
import { DEFAULT_ROLE_GRANTS } from "../src/domain/permissions/catalog";
import { hashToken, newToken } from "../src/domain/platform-auth/crypto";
import { provisionSupportRole } from "../src/adapters/persistence/provision-support-role";
import { createSupportSource } from "../src/adapters/persistence/orm/runtime-sources";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

describe("restricted audited support capability", () => {
  let f: TwoTenantFixture, pool: Pool;
  let system: string,
    admin: string,
    actor: string,
    session: string,
    support: string;
  const role = `ge021_${randomBytes(6).toString("hex")}`;
  const password = "SupportOnlyPassword1234";
  const token = newToken();
  const sql = "SELECT * FROM support_tenant_summary($1,$2,$3,$4)";
  jest.setTimeout(60000);
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url) throw new Error("TEST_DATABASE_URL is required");
    f = await createTwoTenantFixture(url);
    const ownerUrl = new URL(url);
    ownerUrl.searchParams.set("options", `-c search_path=${f.schema}`);
    await provisionSupportRole(
      ownerUrl.toString(),
      role,
      password,
      ["tenant", "staff", "platform", "worker"],
      ["tenant-secret", "staff-secret", "platform-secret", "worker-secret"],
    );
    const login = new URL(url);
    login.username = role;
    login.password = password;
    login.searchParams.set("options", `-c search_path=${f.schema}`);
    pool = new Pool({
      connectionString: login.toString(),
      application_name: role,
    });
    system = (
      await f.owner.query("SELECT id FROM actor WHERE system_key='system'")
    )[0].id;
    await f.owner.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.request_id',$2,false),set_config('app.event_time',$3,false),set_config('app.action','fixture',false),set_config('app.tenant_id','',false)",
      [system, randomUUID(), new Date().toISOString()],
    );
    admin = (
      await f.owner.query(
        "INSERT INTO platform_admin(login_name,password_hash,status,created_at,created_by) VALUES ('support-admin','hash','active',now(),$1) RETURNING id",
        [system],
      )
    )[0].id;
    actor = (
      await f.owner.query(
        "INSERT INTO actor(kind,platform_admin_id,created_at) VALUES ('platform_admin',$1,now()) RETURNING id",
        [admin],
      )
    )[0].id;
    session = (
      await f.owner.query(
        "INSERT INTO platform_session(platform_admin_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES ($1,'refresh',$2,clock_timestamp()+interval '1 hour',clock_timestamp()+interval '2 hours',now(),$3) RETURNING id",
        [admin, hashToken(token), system],
      )
    )[0].id;
    await f.owner.query("SELECT set_config('app.tenant_id',$1,false)", [
      f.a.id,
    ]);
    await f.owner.query(
      "SELECT setval(pg_get_serial_sequence('support_session','id'), $1::bigint, false)",
      ["9007199254740993"],
    );
    support = (
      await f.owner.query(
        "INSERT INTO support_session(tenant_id,platform_admin_id,reason,expires_at,created_at,created_by) VALUES ($1,$2,'investigation',clock_timestamp()+interval '1 hour',now(),$3) RETURNING id",
        [f.a.id, admin, system],
      )
    )[0].id;
  });
  afterAll(async () => {
    if (pool) await pool.end();
    if (f) {
      await f.owner.query(`DROP OWNED BY ${role}`);
      await f.owner.query(`DROP ROLE ${role}`);
      await f.cleanup();
    }
  });
  const invoke = (value = token, id = support) =>
    pool.query(sql, [value, id, randomUUID(), new Date()]);
  it("grants only the function and requires the raw bearer token", async () => {
    await expect(
      pool.query("SELECT * FROM platform_session"),
    ).rejects.toThrow();
    await expect(pool.query("SELECT * FROM tenant")).rejects.toThrow();
    await expect(pool.query("SELECT * FROM support_session")).rejects.toThrow();
    await expect(pool.query("SELECT * FROM audit_event")).rejects.toThrow();
    await expect(
      f.pool.query(sql, [token, support, randomUUID(), new Date()]),
    ).rejects.toThrow();
    await expect(invoke(hashToken(token))).rejects.toThrow();
    await expect(invoke(newToken())).rejects.toThrow();
    await expect(invoke(token, "9007199254740994")).rejects.toThrow();
    const grants = await f.owner.query(
      "SELECT has_function_privilege('public', $1::regprocedure, 'EXECUTE') AS public",
      [`${f.schema}.support_tenant_summary(text,bigint,uuid,timestamptz)`],
    );
    expect(grants[0].public).toBe(false);
    const login = new URL(process.env.TEST_DATABASE_URL!);
    login.username = role;
    login.password = password;
    login.searchParams.set("options", `-c search_path=${f.schema}`);
    const source = await createSupportSource(login.toString(), role);
    await source.dataSource.destroy();
  });
  it("returns one tenant and inserts a redacted audit event in the transaction", async () => {
    const req = randomUUID();
    expect(support).toBe("9007199254740993");
    const eventTime = new Date();
    const result = await pool.query(sql, [token, support, req, eventTime]);
    expect(result.rows).toEqual([
      { id: f.a.id, name: "A", status: "active", default_locale: "en" },
    ]);
    const rows = await f.owner.query(
      "SELECT tenant_id,support_session_id,action,subject_type,subject_id,reason,actor_name_snapshot,request_id,created_by,created_at,before_data,after_data FROM audit_event WHERE request_id=$1",
      [req],
    );
    expect(rows).toEqual([
      {
        tenant_id: f.a.id,
        support_session_id: support,
        action: "support.read",
        subject_type: "tenant",
        subject_id: f.a.id,
        reason: "investigation",
        actor_name_snapshot: "support-admin",
        request_id: req,
        created_by: actor,
        created_at: eventTime,
        before_data: null,
        after_data: null,
      },
    ]);
    const client = await pool.connect();
    const rolled = randomUUID();
    try {
      await client.query("BEGIN");
      await client.query(sql, [token, support, rolled, new Date()]);
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
    expect(
      await f.owner.query("SELECT id FROM audit_event WHERE request_id=$1", [
        rolled,
      ]),
    ).toHaveLength(0);
  });
  it("rejects inactive, revoked, expired and blank-reason sessions", async () => {
    const mutations: Array<[string, string]> = [
      [
        "UPDATE platform_admin SET status='inactive' WHERE id=$1",
        "UPDATE platform_admin SET status='active' WHERE id=$1",
      ],
      [
        "UPDATE platform_session SET revoked_at=clock_timestamp() WHERE id=$1",
        "UPDATE platform_session SET revoked_at=NULL WHERE id=$1",
      ],
      [
        "UPDATE platform_session SET access_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
        "UPDATE platform_session SET access_expires_at=clock_timestamp()+interval '1 hour' WHERE id=$1",
      ],
      [
        "UPDATE platform_session SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
        "UPDATE platform_session SET expires_at=clock_timestamp()+interval '2 hours' WHERE id=$1",
      ],
      [
        "UPDATE support_session SET reason='   ' WHERE id=$1",
        "UPDATE support_session SET reason='investigation' WHERE id=$1",
      ],
      [
        "UPDATE support_session SET ended_at=clock_timestamp() WHERE id=$1",
        "UPDATE support_session SET ended_at=NULL WHERE id=$1",
      ],
      [
        "UPDATE support_session SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
        "UPDATE support_session SET expires_at=clock_timestamp()+interval '1 hour' WHERE id=$1",
      ],
    ];
    for (const [change, restore] of mutations) {
      const id = change.includes("platform_admin")
        ? admin
        : change.includes("platform_session")
          ? session
          : support;
      await f.owner.query(change, [id]);
      await expect(invoke()).rejects.toThrow();
      await f.owner.query(restore, [id]);
    }
  });
  it("rejects a valid platform token belonging to another administrator", async () => {
    const otherToken = newToken();
    await f.owner.query("SELECT set_config('app.tenant_id','',false)");
    const otherAdmin = (
      await f.owner.query(
        "INSERT INTO platform_admin(login_name,password_hash,status,created_at,created_by) VALUES ('other-admin','hash','active',now(),$1) RETURNING id",
        [system],
      )
    )[0].id;
    await f.owner.query(
      "INSERT INTO actor(kind,platform_admin_id,created_at) VALUES ('platform_admin',$1,now())",
      [otherAdmin],
    );
    await f.owner.query(
      "INSERT INTO platform_session(platform_admin_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES ($1,'other-refresh',$2,clock_timestamp()+interval '1 hour',clock_timestamp()+interval '2 hours',now(),$3)",
      [otherAdmin, hashToken(otherToken), system],
    );
    await f.owner.query("SELECT set_config('app.tenant_id',$1,false)", [
      f.a.id,
    ]);
    await expect(invoke(otherToken)).rejects.toThrow();
  });

  it("rejects missing, non-finite and excessively skewed application event times", async () => {
    for (const value of [
      null,
      "infinity",
      "-infinity",
      new Date(Date.now() - 301_000),
      new Date(Date.now() + 301_000),
    ]) {
      const req = randomUUID();
      await expect(
        pool.query(sql, [token, support, req, value]),
      ).rejects.toThrow();
      expect(
        await f.owner.query("SELECT id FROM audit_event WHERE request_id=$1", [
          req,
        ]),
      ).toHaveLength(0);
    }
  });

  it("does not return a read when its audit insert fails", async () => {
    await f.owner.query(
      "ALTER TABLE audit_event ADD CONSTRAINT ge021_reject_support CHECK (action <> 'support.read') NOT VALID",
    );
    try {
      await expect(invoke()).rejects.toThrow();
    } finally {
      await f.owner.query(
        "ALTER TABLE audit_event DROP CONSTRAINT ge021_reject_support",
      );
    }
  });

  it("checks expiry after waiting for the support row lock", async () => {
    await f.owner.query(
      "UPDATE support_session SET expires_at=clock_timestamp()+interval '1 second' WHERE id=$1",
      [support],
    );
    await f.owner.startTransaction();
    await f.owner.query(
      "SELECT id FROM support_session WHERE id=$1 FOR UPDATE",
      [support],
    );
    const req = randomUUID();
    const pending = pool.query(sql, [token, support, req, new Date()]);
    const rejected = expect(pending).rejects.toThrow();
    try {
      await new Promise((resolve) => setTimeout(resolve, 1300));
      await f.owner.commitTransaction();
      await rejected;
      expect(
        await f.owner.query("SELECT id FROM audit_event WHERE request_id=$1", [
          req,
        ]),
      ).toHaveLength(0);
    } finally {
      if (f.owner.isTransactionActive) await f.owner.rollbackTransaction();
      await f.owner.query(
        "UPDATE support_session SET expires_at=clock_timestamp()+interval '1 hour' WHERE id=$1",
        [support],
      );
    }
  });
  it("rejects a support session ended while the read waits", async () => {
    await f.owner.startTransaction();
    await f.owner.query(
      "UPDATE support_session SET ended_at=clock_timestamp() WHERE id=$1",
      [support],
    );
    const req = randomUUID();
    const rejected = expect(
      pool.query(sql, [token, support, req, new Date()]),
    ).rejects.toThrow();
    try {
      await new Promise((resolve) => setTimeout(resolve, 100));
      await f.owner.commitTransaction();
      await rejected;
      expect(
        await f.owner.query("SELECT id FROM audit_event WHERE request_id=$1", [
          req,
        ]),
      ).toHaveLength(0);
    } finally {
      if (f.owner.isTransactionActive) await f.owner.rollbackTransaction();
      await f.owner.query(
        "UPDATE support_session SET ended_at=NULL WHERE id=$1",
        [support],
      );
    }
  });

  it("serializes administrator-first changes and rejects stale support proofs", async () => {
    const scenarios = [
      "inactive",
      "rotate",
      "revoke",
      "end",
      "expire",
    ] as const;
    for (const scenario of scenarios) {
      const requestId = randomUUID();
      await f.owner.startTransaction();
      let pending: Promise<unknown> | undefined;
      try {
        await f.owner.query("SET LOCAL lock_timeout='2s'");
        await f.owner.query(
          "SELECT id FROM platform_admin WHERE id=$1 FOR UPDATE",
          [admin],
        );
        pending = pool.query(sql, [token, support, requestId, new Date()]);
        const rejected = expect(pending).rejects.toThrow();
        let waiting = false;
        for (let i = 0; i < 100 && !waiting; i++) {
          await f.owner.query("SELECT pg_stat_clear_snapshot()");
          const [row] = await f.owner.query(
            "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock') AS waiting",
            [role],
          );
          waiting = row.waiting;
          if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
        }
        expect(waiting).toBe(true);
        if (scenario === "inactive")
          await f.owner.query(
            "UPDATE platform_admin SET status='inactive' WHERE id=$1",
            [admin],
          );
        if (scenario === "rotate")
          await f.owner.query(
            "UPDATE platform_session SET access_token_hash=$2 WHERE id=$1",
            [session, hashToken(newToken())],
          );
        if (scenario === "revoke")
          await f.owner.query(
            "UPDATE platform_session SET revoked_at=clock_timestamp() WHERE id=$1",
            [session],
          );
        if (scenario === "end")
          await f.owner.query(
            "UPDATE support_session SET ended_at=clock_timestamp() WHERE id=$1",
            [support],
          );
        if (scenario === "expire")
          await f.owner.query(
            "UPDATE support_session SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
            [support],
          );
        await f.owner.commitTransaction();
        await rejected;
        expect(
          await f.owner.query(
            "SELECT id FROM audit_event WHERE request_id=$1",
            [requestId],
          ),
        ).toHaveLength(0);
      } finally {
        if (f.owner.isTransactionActive) await f.owner.rollbackTransaction();
        if (pending) await pending.catch(() => {});
        await f.owner.query(
          "UPDATE platform_admin SET status='active' WHERE id=$1",
          [admin],
        );
        await f.owner.query(
          "UPDATE platform_session SET access_token_hash=$2,revoked_at=NULL WHERE id=$1",
          [session, hashToken(token)],
        );
        await f.owner.query(
          "UPDATE support_session SET ended_at=NULL,expires_at=clock_timestamp()+interval '1 hour' WHERE id=$1",
          [support],
        );
      }
    }
  });

  it("keeps the audit event invisible to other transactions until support read commit", async () => {
    const client = await pool.connect();
    const requestId = randomUUID();
    try {
      await client.query("BEGIN");
      await client.query(sql, [token, support, requestId, new Date()]);
      expect(
        await f.owner.query("SELECT id FROM audit_event WHERE request_id=$1", [
          requestId,
        ]),
      ).toHaveLength(0);
      await client.query("COMMIT");
      expect(
        await f.owner.query("SELECT id FROM audit_event WHERE request_id=$1", [
          requestId,
        ]),
      ).toHaveLength(1);
    } finally {
      await client.query("ROLLBACK").catch(() => undefined);
      client.release();
    }
  });

  it("upgrades GE-021 in place while retaining restricted function grants", async () => {
    const suffix = randomBytes(5).toString("hex"),
      schema = `ge022_upgrade_${suffix}`,
      upgradeRole = `ge022u_${suffix}`;
    await f.owner.query(`CREATE SCHEMA ${schema}`);
    const env = {
      ...process.env,
      DATABASE_URL: process.env.TEST_DATABASE_URL!,
      PGOPTIONS: `-c search_path=${schema}`,
      TEST_MIGRATION_TARGET: "1800000000011",
    };
    const ownerUrl = new URL(process.env.TEST_DATABASE_URL!);
    ownerUrl.searchParams.set("options", `-c search_path=${schema}`);
    try {
      execFileSync(
        process.execPath,
        [
          "node_modules/typeorm/cli.js",
          "migration:run",
          "-d",
          "test/historical-data-source.cjs",
        ],
        { env, stdio: "pipe" },
      );
      await provisionSupportRole(
        ownerUrl.toString(),
        upgradeRole,
        password,
        ["tenant", "staff", "platform", "worker"],
        ["tenant-secret", "staff-secret", "platform-secret", "worker-secret"],
      );
      const prior = new Pool({ connectionString: ownerUrl.toString() });
      const candidateToken = newToken();
      let tenantId: string, supportId: string, platformActor: string;
      let client: PoolClient | undefined;
      try {
        client = await prior.connect();
        const systemId = (
          await client.query("SELECT id FROM actor WHERE system_key='system'")
        ).rows[0].id as string;
        const at = new Date();
        await client.query("BEGIN");
        await client.query(
          "SELECT set_config('app.actor_id',$1,true),set_config('app.request_id',$2,true),set_config('app.event_time',$3,true),set_config('app.action','fixture',true),set_config('app.tenant_id','',true)",
          [systemId, randomUUID(), at.toISOString()],
        );
        tenantId = (
          await client.query(
            "INSERT INTO tenant(name,status,default_locale,created_at,created_by) VALUES ('Upgrade tenant','active','en',$1,$2) RETURNING id",
            [at, systemId],
          )
        ).rows[0].id as string;
        await client.query("SELECT set_config('app.tenant_id',$1,true)", [
          tenantId,
        ]);
        const userId = (
          await client.query(
            "INSERT INTO app_user(login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ('upgrade-user','hash',false,'active',$1,$2) RETURNING id",
            [at, systemId],
          )
        ).rows[0].id as string;
        const memberId = (
          await client.query(
            "INSERT INTO tenant_membership(tenant_id,user_id,display_name,status,created_at,created_by) VALUES ($1,$2,'Admin','active',$3,$4) RETURNING id",
            [tenantId, userId, at, systemId],
          )
        ).rows[0].id as string;
        const roleId = (
          await client.query(
            "INSERT INTO tenant_role(tenant_id,name,protected_admin,status,created_at,created_by) VALUES ($1,'Tenant Admin',true,'active',$2,$3) RETURNING id",
            [tenantId, at, systemId],
          )
        ).rows[0].id as string;
        for (const key of DEFAULT_ROLE_GRANTS["Tenant Admin"])
          await client.query(
            "INSERT INTO role_permission(tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,$4,$5)",
            [tenantId, roleId, key, at, systemId],
          );
        await client.query(
          "INSERT INTO membership_role(tenant_id,membership_id,role_id,created_at,created_by) VALUES ($1,$2,$3,$4,$5)",
          [tenantId, memberId, roleId, at, systemId],
        );
        await client.query("SELECT set_config('app.tenant_id','',true)");
        const platformId = (
          await client.query(
            "INSERT INTO platform_admin(login_name,password_hash,status,created_at,created_by) VALUES ('upgrade-platform','hash','active',$1,$2) RETURNING id",
            [at, systemId],
          )
        ).rows[0].id as string;
        platformActor = (
          await client.query(
            "INSERT INTO actor(kind,platform_admin_id,created_at) VALUES ('platform_admin',$1,$2) RETURNING id",
            [platformId, at],
          )
        ).rows[0].id as string;
        await client.query(
          "INSERT INTO platform_session(platform_admin_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES ($1,'upgrade-refresh',$2,clock_timestamp()+interval '1 hour',clock_timestamp()+interval '2 hours',$3,$4)",
          [platformId, hashToken(candidateToken), at, systemId],
        );
        await client.query("SELECT set_config('app.tenant_id',$1,true)", [
          tenantId,
        ]);
        supportId = (
          await client.query(
            "INSERT INTO support_session(tenant_id,platform_admin_id,reason,expires_at,created_at,created_by) VALUES ($1,$2,'upgrade proof',clock_timestamp()+interval '1 hour',$3,$4) RETURNING id",
            [tenantId, platformId, at, systemId],
          )
        ).rows[0].id as string;
        await client.query("COMMIT");
      } catch (error) {
        if (client) await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client?.release();
        await prior.end();
      }
      const acl = () =>
        f.owner.query(
          "SELECT p.proowner::regrole::text AS owner,p.proacl::text AS acl,p.oid::text AS oid FROM pg_proc p WHERE p.oid=$1::regprocedure",
          [`${schema}.support_tenant_summary(text,bigint,uuid,timestamptz)`],
        );
      const before = await acl();
      execFileSync(
        process.execPath,
        [
          "node_modules/typeorm/cli.js",
          "migration:run",
          "-d",
          "dist/adapters/persistence/data-source.js",
        ],
        { env, stdio: "pipe" },
      );
      expect(await acl()).toEqual(before);
      const login = new URL(ownerUrl);
      login.username = upgradeRole;
      login.password = password;
      const restricted = new Pool({ connectionString: login.toString() });
      try {
        await expect(
          restricted.query("SELECT * FROM platform_session"),
        ).rejects.toThrow();
        await expect(
          restricted.query(sql, [newToken(), "1", randomUUID(), new Date()]),
        ).rejects.toThrow("Support session unavailable");
        const requestId = randomUUID();
        const eventTime = new Date();
        const result = await restricted.query(sql, [
          candidateToken,
          supportId,
          requestId,
          eventTime,
        ]);
        expect(result.rows).toEqual([
          {
            id: tenantId,
            name: "Upgrade tenant",
            status: "active",
            default_locale: "en",
          },
        ]);
        const events = await f.owner.query(
          `SELECT tenant_id,support_session_id,action,subject_type,subject_id,reason,actor_name_snapshot,request_id,created_at,created_by FROM ${schema}.audit_event WHERE request_id=$1`,
          [requestId],
        );
        expect(events).toEqual([
          {
            tenant_id: tenantId,
            support_session_id: supportId,
            action: "support.read",
            subject_type: "tenant",
            subject_id: tenantId,
            reason: "upgrade proof",
            actor_name_snapshot: "upgrade-platform",
            request_id: requestId,
            created_at: eventTime,
            created_by: platformActor,
          },
        ]);
        expect(
          (
            await restricted.query(
              "SELECT has_function_privilege(current_user,$1::regprocedure,'EXECUTE') AS allowed",
              [
                `${schema}.support_tenant_summary(text,bigint,uuid,timestamptz)`,
              ],
            )
          ).rows[0].allowed,
        ).toBe(true);
      } finally {
        await restricted.end();
      }
    } finally {
      const exists = await f.owner.query(
        "SELECT 1 FROM pg_roles WHERE rolname=$1",
        [upgradeRole],
      );
      if (exists.length) {
        await f.owner.query(`DROP OWNED BY ${upgradeRole}`);
        await f.owner.query(`DROP ROLE ${upgradeRole}`);
      }
      await f.owner.query(`DROP SCHEMA ${schema} CASCADE`);
    }
  });

  it("fails runtime role verification on missing function or extra table privilege", async () => {
    const login = new URL(process.env.TEST_DATABASE_URL!);
    login.username = role;
    login.password = password;
    login.searchParams.set("options", `-c search_path=${f.schema}`);
    await f.owner.query(
      `REVOKE EXECUTE ON FUNCTION ${f.schema}.support_tenant_summary(text,bigint,uuid,timestamptz) FROM ${role}`,
    );
    try {
      await expect(
        createSupportSource(login.toString(), role),
      ).rejects.toThrow();
    } finally {
      await f.owner.query(
        `GRANT EXECUTE ON FUNCTION ${f.schema}.support_tenant_summary(text,bigint,uuid,timestamptz) TO ${role}`,
      );
    }
    await f.owner.query(`GRANT SELECT ON ${f.schema}.tenant TO ${role}`);
    try {
      await expect(
        createSupportSource(login.toString(), role),
      ).rejects.toThrow();
    } finally {
      await f.owner.query(`REVOKE SELECT ON ${f.schema}.tenant FROM ${role}`);
    }
  });

  it("denies the existing separately provisioned platform, staff and worker roles", async () => {
    const suffix = randomBytes(5).toString("hex");
    const names = [`ge021s_${suffix}`, `ge021p_${suffix}`, `ge021w_${suffix}`];
    const passwords = [
      "StaffOnlyPassword1234",
      "PlatformOnlyPassword1234",
      "WorkerOnlyPassword1234",
    ];
    const env = {
      ...process.env,
      DATABASE_URL: process.env.TEST_DATABASE_URL!,
      PGOPTIONS: `-c search_path=${f.schema}`,
      TENANT_DB_ROLE: decodeURIComponent(
        new URL(f.pool.options.connectionString!).username,
      ),
      TENANT_DB_PASSWORD: "TestOnlyPassword1234",
      STAFF_AUTH_DB_ROLE: names[0],
      STAFF_AUTH_DB_PASSWORD: passwords[0],
      PLATFORM_AUTH_ROLE: names[1],
      PLATFORM_AUTH_PASSWORD: passwords[1],
      PLATFORM_AUTH_DB_PASSWORD: passwords[1],
      MEDIA_WORKER_DB_ROLE: names[2],
      MEDIA_WORKER_DB_PASSWORD: passwords[2],
    };
    try {
      for (const script of [
        "staff-auth/provision-staff-role.js",
        "platform-auth/provision-platform-auth-role.js",
        "media/provision-media-worker-role.js",
      ])
        execFileSync(
          process.execPath,
          [`dist/adapters/persistence/${script}`],
          { env, stdio: "pipe" },
        );
      for (let i = 0; i < names.length; i++) {
        const login = new URL(process.env.TEST_DATABASE_URL!);
        login.username = names[i];
        login.password = passwords[i];
        login.searchParams.set("options", `-c search_path=${f.schema}`);
        const restricted = new Pool({ connectionString: login.toString() });
        try {
          await expect(
            restricted.query(sql, [token, support, randomUUID(), new Date()]),
          ).rejects.toThrow();
        } finally {
          await restricted.end();
        }
      }
    } finally {
      for (const name of names) {
        const exists = await f.owner.query(
          "SELECT 1 FROM pg_roles WHERE rolname=$1",
          [name],
        );
        if (exists.length) {
          await f.owner.query(`DROP OWNED BY ${name}`);
          await f.owner.query(`DROP ROLE ${name}`);
        }
      }
    }
  });
  it("upgrades an existing schema before provisioning the support role", async () => {
    const suffix = randomBytes(5).toString("hex");
    const schema = `ge021_upgrade_${suffix}`,
      newRole = `ge021u_${suffix}`;
    await f.owner.query(`CREATE SCHEMA ${schema}`);
    const env = {
      ...process.env,
      DATABASE_URL: process.env.TEST_DATABASE_URL!,
      PGOPTIONS: `-c search_path=${schema}`,
      TEST_MIGRATION_TARGET: "1800000000010",
    };
    const ownerUrl = new URL(process.env.TEST_DATABASE_URL!);
    ownerUrl.searchParams.set("options", `-c search_path=${schema}`);
    const provision = () =>
      provisionSupportRole(
        ownerUrl.toString(),
        newRole,
        password,
        ["tenant", "staff", "platform", "worker"],
        ["tenant-secret", "staff-secret", "platform-secret", "worker-secret"],
      );
    try {
      execFileSync(
        process.execPath,
        [
          "node_modules/typeorm/cli.js",
          "migration:run",
          "-d",
          "test/historical-data-source.cjs",
        ],
        { env, stdio: "pipe" },
      );
      await expect(provision()).rejects.toThrow(
        "Support capability unavailable",
      );
      execFileSync(
        process.execPath,
        [
          "node_modules/typeorm/cli.js",
          "migration:run",
          "-d",
          "dist/adapters/persistence/data-source.js",
        ],
        { env, stdio: "pipe" },
      );
      await provision();
      await provision();
      const login = new URL(ownerUrl);
      login.username = newRole;
      login.password = password;
      const source = await createSupportSource(login.toString(), newRole);
      await source.dataSource.destroy();
    } finally {
      const exists = await f.owner.query(
        "SELECT 1 FROM pg_roles WHERE rolname=$1",
        [newRole],
      );
      if (exists.length) {
        await f.owner.query(`DROP OWNED BY ${newRole}`);
        await f.owner.query(`DROP ROLE ${newRole}`);
      }
      await f.owner.query(`DROP SCHEMA ${schema} CASCADE`);
    }
  });
});
