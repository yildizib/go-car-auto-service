import { randomBytes, randomUUID } from "node:crypto";
import { newToken, hashToken } from "../src/domain/platform-auth/crypto";
import { OrmSupportRead } from "../src/adapters/persistence/support-read/orm-support-read";
import { createSupportSource } from "../src/adapters/persistence/orm/runtime-sources";
import { provisionSupportRole } from "../src/adapters/persistence/provision-support-role";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

describe("ORM support read capability", () => {
  let fixture: TwoTenantFixture;
  let system: string, admin: string, supportId: string;
  const role = `ge015s_${randomBytes(6).toString("hex")}`;
  const password = "SupportOnlyPassword1234";
  const accessToken = newToken();

  beforeAll(async () => {
    const url = requiredUrl();
    fixture = await createTwoTenantFixture(url);
    const ownerUrl = new URL(url);
    ownerUrl.searchParams.set("options", `-c search_path=${fixture.schema}`);
    await provisionSupportRole(
      ownerUrl.toString(),
      role,
      password,
      ["tenant", "staff", "platform", "worker"],
      ["tenant-secret", "staff-secret", "platform-secret", "worker-secret"],
    );
    system = (
      await fixture.owner.query(
        "SELECT id FROM actor WHERE system_key='system'",
      )
    )[0].id;
    await fixture.owner.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.request_id',$2,false),set_config('app.event_time',$3,false),set_config('app.action','fixture',false),set_config('app.tenant_id','',false)",
      [system, randomUUID(), new Date().toISOString()],
    );
    admin = (
      await fixture.owner.query(
        "INSERT INTO platform_admin(login_name,password_hash,status,created_at,created_by) VALUES ('orm-support','hash','active',now(),$1) RETURNING id",
        [system],
      )
    )[0].id;
    await fixture.owner.query(
      "INSERT INTO actor(kind,platform_admin_id,created_at) VALUES ('platform_admin',$1,now())",
      [admin],
    );
    await fixture.owner.query(
      "INSERT INTO platform_session(platform_admin_id,refresh_token_hash,access_token_hash,access_expires_at,expires_at,created_at,created_by) VALUES ($1,'refresh',$2,clock_timestamp()+interval '1 hour',clock_timestamp()+interval '2 hours',now(),$3)",
      [admin, hashToken(accessToken), system],
    );
    await fixture.owner.query("SELECT set_config('app.tenant_id',$1,false)", [
      fixture.a.id,
    ]);
    await fixture.owner.query(
      "SELECT setval(pg_get_serial_sequence('support_session','id'), $1::bigint, false)",
      ["9007199254740993"],
    );
    supportId = (
      await fixture.owner.query(
        "INSERT INTO support_session(tenant_id,platform_admin_id,reason,expires_at,created_at,created_by) VALUES ($1,$2,'adapter investigation',clock_timestamp()+interval '1 hour',now(),$3) RETURNING id",
        [fixture.a.id, admin, system],
      )
    )[0].id;
  });

  afterAll(async () => {
    if (fixture) {
      await fixture.owner.query(`DROP OWNED BY ${role}`);
      await fixture.owner.query(`DROP ROLE ${role}`);
      await fixture.cleanup();
    }
  });

  const source = async () => {
    const url = new URL(requiredUrl());
    url.username = role;
    url.password = password;
    url.searchParams.set("options", `-c search_path=${fixture.schema}`);
    return createSupportSource(url.toString(), role);
  };
  const request = () => ({
    accessToken,
    supportSessionId: supportId,
    requestId: randomUUID(),
  });

  it("rejects an unverified source and a mismatched checked-out role", async () => {
    await expect(
      new OrmSupportRead(
        { role: "support", dataSource: fixture.owner.connection },
        role,
      ).readTenantSummary(request()),
    ).rejects.toThrow("Support read unavailable");
    const scoped = await source();
    const runner = scoped.dataSource.createQueryRunner();
    jest.spyOn(scoped.dataSource, "createQueryRunner").mockReturnValue(runner);
    const query = runner.query.bind(runner);
    jest.spyOn(runner, "query").mockImplementation(async (...args) => {
      if (args[0] === "SELECT current_user AS name")
        return [{ name: "another_role" }];
      return query(...args);
    });
    try {
      const input = request();
      await expect(
        new OrmSupportRead(scoped, role).readTenantSummary(input),
      ).rejects.toThrow("Support read unavailable");
      expect(
        await fixture.owner.query(
          "SELECT id FROM audit_event WHERE request_id=$1",
          [input.requestId],
        ),
      ).toHaveLength(0);
    } finally {
      if (scoped.dataSource.isInitialized) await scoped.dataSource.destroy();
    }
  });

  it("uses only the fixed function and preserves bigint IDs as strings", async () => {
    const scoped = await source();
    try {
      const adapter = new OrmSupportRead(scoped, role);
      const input = request();
      expect(scoped.role).toBe("support");
      expect(role).toMatch(/^[a-z][a-z0-9_]{0,62}$/);
      expect(input.accessToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(input.supportSessionId).toMatch(/^[1-9][0-9]*$/);
      expect(input.requestId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
      const result = await adapter.readTenantSummary(input);
      expect(supportId).toBe("9007199254740993");
      expect(result).toEqual({
        id: fixture.a.id,
        name: "A",
        status: "active",
        defaultLocale: "en",
      });
      await expect(
        scoped.dataSource.query("SELECT * FROM tenant"),
      ).rejects.toThrow();
      await expect(
        scoped.dataSource.query("SELECT * FROM audit_event"),
      ).rejects.toThrow();
      const events = await fixture.owner.query(
        "SELECT before_data,after_data FROM audit_event WHERE request_id=$1",
        [input.requestId],
      );
      expect(events).toHaveLength(1);
      expect(JSON.stringify(events[0])).not.toContain(accessToken);
    } finally {
      if (scoped.dataSource.isInitialized) await scoped.dataSource.destroy();
    }
  });

  it("rejects malformed inputs and never exposes PostgreSQL error detail", async () => {
    const scoped = await source();
    try {
      const adapter = new OrmSupportRead(scoped, role);
      await expect(
        adapter.readTenantSummary(
          null as unknown as ReturnType<typeof request>,
        ),
      ).rejects.toThrow("Support read unavailable");
      for (const invalid of [
        { ...request(), accessToken: "raw-token-must-not-appear" },
        { ...request(), supportSessionId: "01" },
        { ...request(), supportSessionId: "9223372036854775808" },
        { ...request(), supportSessionId: 1 as unknown as string },
        { ...request(), requestId: "not-a-uuid" },
      ]) {
        await expect(adapter.readTenantSummary(invalid)).rejects.toThrow(
          "Support read unavailable",
        );
      }
      await expect(
        adapter.readTenantSummary({
          ...request(),
          accessToken: newToken(),
        }),
      ).rejects.toThrow("Support read unavailable");
      await expect(
        new OrmSupportRead(
          scoped,
          role,
          () => new Date(Number.NaN),
        ).readTenantSummary(request()),
      ).rejects.toThrow("Support read unavailable");
      await expect(
        new OrmSupportRead(
          scoped,
          role,
          () => null as unknown as Date,
        ).readTenantSummary(request()),
      ).rejects.toThrow("Support read unavailable");
    } finally {
      if (scoped.dataSource.isInitialized) await scoped.dataSource.destroy();
    }
  });

  it("rejects malformed fixed-function rows without bigint coercion", async () => {
    for (const rows of [
      [],
      [
        {
          id: "1",
          name: "A",
          status: "active",
          default_locale: "en",
        },
        {
          id: "2",
          name: "B",
          status: "active",
          default_locale: "en",
        },
      ],
      [
        {
          id: 9007199254740992,
          name: "A",
          status: "active",
          default_locale: "en",
        },
      ],
      [
        {
          id: "9223372036854775808",
          name: "A",
          status: "active",
          default_locale: "en",
        },
      ],
      [{ id: "9007199254740993", name: "A", status: "active" }],
    ]) {
      const scoped = await source();
      const runner = scoped.dataSource.createQueryRunner();
      jest
        .spyOn(scoped.dataSource, "createQueryRunner")
        .mockReturnValue(runner);
      const query = runner.query.bind(runner);
      jest.spyOn(runner, "query").mockImplementation(async (...args) => {
        if (String(args[0]).startsWith("SELECT * FROM support_tenant_summary"))
          return rows;
        return query(...args);
      });
      try {
        await expect(
          new OrmSupportRead(scoped, role).readTenantSummary(request()),
        ).rejects.toThrow("Support read unavailable");
      } finally {
        if (scoped.dataSource.isInitialized) await scoped.dataSource.destroy();
      }
    }
  });

  it("returns a >2^53 tenant ID only as the exact PostgreSQL decimal string", async () => {
    const scoped = await source();
    const runner = scoped.dataSource.createQueryRunner();
    jest.spyOn(scoped.dataSource, "createQueryRunner").mockReturnValue(runner);
    const query = runner.query.bind(runner);
    jest.spyOn(runner, "query").mockImplementation(async (...args) => {
      if (String(args[0]).startsWith("SELECT * FROM support_tenant_summary"))
        return [
          {
            id: "9007199254740993",
            name: "Large tenant",
            status: "active",
            default_locale: "en",
          },
        ];
      return query(...args);
    });
    try {
      await expect(
        new OrmSupportRead(scoped, role).readTenantSummary(request()),
      ).resolves.toMatchObject({ id: "9007199254740993" });
    } finally {
      if (scoped.dataSource.isInitialized) await scoped.dataSource.destroy();
    }
  });

  it("buffers the result until COMMIT and cleanup complete", async () => {
    const scoped = await source();
    const runner = scoped.dataSource.createQueryRunner();
    jest.spyOn(scoped.dataSource, "createQueryRunner").mockReturnValue(runner);
    const commit = runner.commitTransaction.bind(runner);
    let releaseCommit!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseCommit = resolve;
    });
    let entered!: () => void;
    const enteredCommit = new Promise<void>((resolve) => {
      entered = resolve;
    });
    jest.spyOn(runner, "commitTransaction").mockImplementation(async () => {
      entered();
      await gate;
      await commit();
    });
    const input = request();
    const pending = new OrmSupportRead(scoped, role).readTenantSummary(input);
    await enteredCommit;
    expect(
      await fixture.owner.query(
        "SELECT id FROM audit_event WHERE request_id=$1",
        [input.requestId],
      ),
    ).toHaveLength(0);
    releaseCommit();
    await expect(pending).resolves.toMatchObject({ id: fixture.a.id });
    expect(
      await fixture.owner.query(
        "SELECT id FROM audit_event WHERE request_id=$1",
        [input.requestId],
      ),
    ).toHaveLength(1);
    if (scoped.dataSource.isInitialized) await scoped.dataSource.destroy();
  });

  it("fails closed after an ambiguous COMMIT acknowledgement without retrying", async () => {
    const scoped = await source();
    const runner = scoped.dataSource.createQueryRunner();
    jest.spyOn(scoped.dataSource, "createQueryRunner").mockReturnValue(runner);
    const commit = runner.commitTransaction.bind(runner);
    jest.spyOn(runner, "commitTransaction").mockImplementation(async () => {
      await commit();
      throw new Error("lost acknowledgement");
    });
    const input = request();
    const adapter = new OrmSupportRead(scoped, role);
    await expect(adapter.readTenantSummary(input)).rejects.toThrow(
      "Support read outcome unknown",
    );
    expect(
      await fixture.owner.query(
        "SELECT id FROM audit_event WHERE request_id=$1",
        [input.requestId],
      ),
    ).toHaveLength(1);
    await expect(adapter.readTenantSummary(request())).rejects.toThrow(
      "Support read unavailable",
    );
  });

  it("does not expose a result after a rejected COMMIT", async () => {
    const scoped = await source();
    const runner = scoped.dataSource.createQueryRunner();
    jest.spyOn(scoped.dataSource, "createQueryRunner").mockReturnValue(runner);
    jest
      .spyOn(runner, "commitTransaction")
      .mockRejectedValue(new Error("commit rejected"));
    const input = request();
    const adapter = new OrmSupportRead(scoped, role);
    await expect(adapter.readTenantSummary(input)).rejects.toThrow(
      "Support read outcome unknown",
    );
    expect(
      await fixture.owner.query(
        "SELECT id FROM audit_event WHERE request_id=$1",
        [input.requestId],
      ),
    ).toHaveLength(0);
    await expect(adapter.readTenantSummary(request())).rejects.toThrow(
      "Support read unavailable",
    );
  });

  it("poisons the source if cleanup after COMMIT cannot be proven", async () => {
    const scoped = await source();
    const runner = scoped.dataSource.createQueryRunner();
    jest.spyOn(scoped.dataSource, "createQueryRunner").mockReturnValue(runner);
    const query = runner.query.bind(runner);
    let discards = 0;
    jest.spyOn(runner, "query").mockImplementation(async (...args) => {
      if (args[0] === "DISCARD ALL" && ++discards === 2)
        throw new Error("cleanup failed");
      return query(...args);
    });
    const adapter = new OrmSupportRead(scoped, role);
    await expect(adapter.readTenantSummary(request())).rejects.toThrow(
      "Support read outcome unknown",
    );
    await expect(adapter.readTenantSummary(request())).rejects.toThrow(
      "Support read unavailable",
    );
  });

  it("does not settle the result until cleanup succeeds", async () => {
    const scoped = await source();
    const runner = scoped.dataSource.createQueryRunner();
    jest.spyOn(scoped.dataSource, "createQueryRunner").mockReturnValue(runner);
    const query = runner.query.bind(runner);
    let discards = 0;
    let releaseCleanup!: () => void;
    const cleanup = new Promise<void>((resolve) => {
      releaseCleanup = resolve;
    });
    let enteredCleanup!: () => void;
    const entered = new Promise<void>((resolve) => {
      enteredCleanup = resolve;
    });
    jest.spyOn(runner, "query").mockImplementation(async (...args) => {
      if (args[0] === "DISCARD ALL" && ++discards === 2) {
        enteredCleanup();
        await cleanup;
      }
      return query(...args);
    });
    let settled = false;
    const pending = new OrmSupportRead(scoped, role)
      .readTenantSummary(request())
      .finally(() => {
        settled = true;
      });
    await entered;
    await Promise.resolve();
    expect(settled).toBe(false);
    releaseCleanup();
    await expect(pending).resolves.toMatchObject({ id: fixture.a.id });
    if (scoped.dataSource.isInitialized) await scoped.dataSource.destroy();
  });

  it("fails closed when rollback or release cleanup fails", async () => {
    for (const failure of ["rollback", "release"] as const) {
      const scoped = await source();
      const runner = scoped.dataSource.createQueryRunner();
      jest
        .spyOn(scoped.dataSource, "createQueryRunner")
        .mockReturnValue(runner);
      if (failure === "rollback") {
        const query = runner.query.bind(runner);
        jest.spyOn(runner, "query").mockImplementation(async (...args) => {
          if (
            String(args[0]).startsWith("SELECT * FROM support_tenant_summary")
          )
            throw new Error("function failure");
          return query(...args);
        });
        jest
          .spyOn(runner, "rollbackTransaction")
          .mockRejectedValue(new Error("rollback failure"));
      } else {
        const release = runner.release.bind(runner);
        jest.spyOn(runner, "release").mockImplementation(async () => {
          await release();
          throw new Error("release failure");
        });
      }
      const adapter = new OrmSupportRead(scoped, role);
      await expect(adapter.readTenantSummary(request())).rejects.toThrow(
        failure === "rollback"
          ? "Support read outcome unknown"
          : "Support read outcome unknown",
      );
      await expect(adapter.readTenantSummary(request())).rejects.toThrow(
        "Support read unavailable",
      );
    }
  });

  it("rejects an adapter read when the support session ends or access is revoked while it waits", async () => {
    for (const change of [
      "UPDATE support_session SET ended_at=clock_timestamp() WHERE id=$1",
      "UPDATE platform_session SET revoked_at=clock_timestamp() WHERE platform_admin_id=$1",
    ]) {
      const scoped = await source();
      const input = request();
      await fixture.owner.startTransaction();
      await fixture.owner.query(change, [
        change.startsWith("UPDATE support") ? supportId : admin,
      ]);
      const pending = new OrmSupportRead(scoped, role).readTenantSummary(input);
      try {
        await fixture.owner.commitTransaction();
        await expect(pending).rejects.toThrow("Support read unavailable");
        expect(
          await fixture.owner.query(
            "SELECT id FROM audit_event WHERE request_id=$1",
            [input.requestId],
          ),
        ).toHaveLength(0);
      } finally {
        if (fixture.owner.isTransactionActive)
          await fixture.owner.rollbackTransaction();
        await fixture.owner.query(
          "UPDATE support_session SET ended_at=NULL WHERE id=$1",
          [supportId],
        );
        await fixture.owner.query(
          "UPDATE platform_session SET revoked_at=NULL WHERE platform_admin_id=$1",
          [admin],
        );
        if (scoped.dataSource.isInitialized) await scoped.dataSource.destroy();
      }
    }
  });

  it("prevents an in-flight scope from returning after another scope poisons the source", async () => {
    const scoped = await source();
    const adapter = new OrmSupportRead(scoped, role);
    const owner = fixture.owner;
    await owner.startTransaction();
    await owner.query("SELECT id FROM support_session WHERE id=$1 FOR UPDATE", [
      supportId,
    ]);
    const input = request();
    const pending = adapter.readTenantSummary(input);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const poisonedRunner = scoped.dataSource.createQueryRunner();
    jest
      .spyOn(scoped.dataSource, "createQueryRunner")
      .mockReturnValue(poisonedRunner);
    jest
      .spyOn(poisonedRunner, "query")
      .mockRejectedValue(new Error("cleanup unavailable"));
    await expect(adapter.readTenantSummary(request())).rejects.toThrow(
      "Support read outcome unknown",
    );
    await owner.commitTransaction();
    await expect(pending).rejects.toThrow("Support read outcome unknown");
    expect(
      await owner.query("SELECT id FROM audit_event WHERE request_id=$1", [
        input.requestId,
      ]),
    ).toHaveLength(0);
  });
});

function requiredUrl(): string {
  if (!process.env.TEST_DATABASE_URL)
    throw new Error("TEST_DATABASE_URL is required");
  return process.env.TEST_DATABASE_URL;
}
