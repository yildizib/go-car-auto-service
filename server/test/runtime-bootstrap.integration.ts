import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { NestFactory } from "@nestjs/core";
import { DataSource, Repository } from "typeorm";
import request from "supertest";
import { bootstrap } from "../src/main";
import {
  createRuntimeSources,
  createSupportSource,
  ScopedDataSource,
} from "../src/adapters/persistence/orm/runtime-sources";
import { provisionSupportRole } from "../src/adapters/persistence/provision-support-role";
import { MediaAssetEntity } from "../src/adapters/persistence/orm/work-media.entity";
import { PlatformAuthActorEntity } from "../src/adapters/persistence/platform-auth/orm-platform-scope";
import * as platformScope from "../src/adapters/persistence/platform-auth/orm-platform-scope";
import { RolePermissionEntity } from "../src/adapters/persistence/orm/role-permission.entity";
import {
  createTwoTenantFixture,
  TwoTenantFixture,
} from "./fixtures/two-tenant";

describe("scoped ORM runtime bootstrap", () => {
  let fixture: TwoTenantFixture;
  let roles: string[];
  let tenantRole: string;
  let runtimeEnv: NodeJS.ProcessEnv;
  let sources:
    | {
        tenant: ScopedDataSource<"tenant">;
        staff: ScopedDataSource<"staff">;
        platform: ScopedDataSource<"platform">;
        support: ScopedDataSource<"support">;
      }
    | undefined;

  beforeAll(async () => {
    const ownerUrl = process.env.TEST_DATABASE_URL;
    if (!ownerUrl) throw new Error("TEST_DATABASE_URL required");
    fixture = await createTwoTenantFixture(ownerUrl);
    const suffix = randomBytes(6).toString("hex");
    roles = ["staff", "platform", "support"].map(
      (kind) => `ge015_runtime_${kind}_${suffix}`,
    );
    const tenant = new URL(fixture.pool.options.connectionString!);
    tenantRole = decodeURIComponent(tenant.username);
    tenant.searchParams.set("options", `-c search_path=${fixture.schema}`);
    const password = (index: number) => `RuntimeRolePassword${index}12345`;
    const env = {
      ...process.env,
      DATABASE_URL: ownerUrl,
      PGOPTIONS: `-c search_path=${fixture.schema}`,
      TENANT_DB_ROLE: decodeURIComponent(tenant.username),
      TENANT_DB_PASSWORD: decodeURIComponent(tenant.password),
      STAFF_AUTH_DB_ROLE: roles[0],
      STAFF_AUTH_DB_PASSWORD: password(0),
      PLATFORM_AUTH_ROLE: roles[1],
      PLATFORM_AUTH_PASSWORD: password(1),
      PLATFORM_AUTH_DB_PASSWORD: password(1),
    };
    for (const script of [
      "staff-auth/provision-staff-role.js",
      "platform-auth/provision-platform-auth-role.js",
    ])
      execFileSync(process.execPath, [`dist/adapters/persistence/${script}`], {
        env,
        stdio: "pipe",
      });
    const supportOwner = new URL(ownerUrl);
    supportOwner.searchParams.set(
      "options",
      `-c search_path=${fixture.schema}`,
    );
    await provisionSupportRole(
      supportOwner.toString(),
      roles[2],
      password(2),
      [decodeURIComponent(tenant.username), roles[0], roles[1], "worker"],
      [
        decodeURIComponent(tenant.password),
        password(0),
        password(1),
        "worker-secret",
      ],
    );
    const url = (role: string, secret: string) => {
      const value = new URL(ownerUrl);
      value.username = role;
      value.password = secret;
      value.searchParams.set("options", `-c search_path=${fixture.schema}`);
      return value.toString();
    };
    runtimeEnv = {
      ...env,
      DATABASE_URL: tenant.toString(),
      STAFF_AUTH_DATABASE_URL: url(roles[0], password(0)),
      PLATFORM_AUTH_DATABASE_URL: url(roles[1], password(1)),
      SUPPORT_DATABASE_URL: url(roles[2], password(2)),
      SUPPORT_DB_ROLE: roles[2],
      PLATFORM_MFA_KEY: Buffer.alloc(32, 3).toString("base64"),
      PLATFORM_RATE_HMAC_KEY: Buffer.alloc(32, 4).toString("base64"),
    };
    const api = await createRuntimeSources(
      {
        tenant: tenant.toString(),
        staff: url(roles[0], password(0)),
        platform: url(roles[1], password(1)),
      },
      {
        tenant: decodeURIComponent(tenant.username),
        staff: roles[0],
        platform: roles[1],
      },
    );
    try {
      const support = await createSupportSource(
        url(roles[2], password(2)),
        roles[2],
      );
      sources = { ...api, support };
    } catch (error) {
      await Promise.all(
        Object.values(api).map(({ dataSource }) => dataSource.destroy()),
      );
      throw error;
    }
  });

  afterAll(async () => {
    if (sources)
      await Promise.all(
        Object.values(sources).map(async ({ dataSource }) => {
          if (dataSource.isInitialized) await dataSource.destroy();
        }),
      );
    if (fixture) {
      for (const role of roles ?? []) {
        await fixture.owner.query(`DROP OWNED BY ${role}`);
        await fixture.owner.query(`DROP ROLE ${role}`);
      }
      await fixture.cleanup();
    }
  });

  it("registers the correct scoped entities and keeps support function-only", async () => {
    expect(sources).toBeDefined();
    const runtime = sources!;
    expect(
      Object.values(runtime).every(
        ({ dataSource }) => dataSource.isInitialized,
      ),
    ).toBe(true);
    expect(runtime.tenant.dataSource.hasMetadata(MediaAssetEntity)).toBe(true);
    expect(runtime.tenant.dataSource.hasMetadata(RolePermissionEntity)).toBe(
      true,
    );
    expect(runtime.staff.dataSource.hasMetadata(MediaAssetEntity)).toBe(false);
    expect(
      runtime.platform.dataSource.hasMetadata(PlatformAuthActorEntity),
    ).toBe(true);
    expect(runtime.support.dataSource.entityMetadatas).toEqual([]);
    await expect(
      runtime.support.dataSource.query("SELECT * FROM tenant"),
    ).rejects.toThrow();
  });

  it("destroys tenant, staff, and platform sources when support startup fails", async () => {
    const failed = { ...runtimeEnv };
    failed.SUPPORT_DATABASE_URL = runtimeEnv.SUPPORT_DATABASE_URL!.replace(
      "RuntimeRolePassword212345",
      "WrongSupportPassword12345",
    );
    await expectDestroyed(
      () => bootstrap(failed, false),
      [tenantRole, ...roles.slice(0, 2)],
    );
  });

  it("requires the staff context capability in production bootstrap", async () => {
    await fixture.owner.query(
      `REVOKE EXECUTE ON FUNCTION staff_context_selection(text,bigint,bigint) FROM "${roles[0]}"`,
    );
    try {
      await expect(bootstrap(runtimeEnv, false)).rejects.toThrow(
        "Staff context capability unavailable",
      );
    } finally {
      await fixture.owner.query(
        `GRANT EXECUTE ON FUNCTION staff_context_selection(text,bigint,bigint) TO "${roles[0]}"`,
      );
    }
  });

  it("rejects a current user overridden through connection parameters", async () => {
    const platform = new URL(runtimeEnv.PLATFORM_AUTH_DATABASE_URL!);
    platform.searchParams.set("user", roles[0]);
    platform.searchParams.set("password", "RuntimeRolePassword012345");
    await expect(
      createRuntimeSources(
        {
          tenant: runtimeEnv.DATABASE_URL!,
          staff: runtimeEnv.STAFF_AUTH_DATABASE_URL!,
          platform: platform.toString(),
        },
        {
          tenant: tenantRole,
          staff: roles[0],
          platform: roles[1],
        },
      ),
    ).rejects.toThrow("Unsafe runtime database role");
  });

  it("destroys every acquired source when the system actor is unavailable", async () => {
    const absent = jest
      .spyOn(Repository.prototype, "findOne")
      .mockResolvedValue(null);
    try {
      await expectDestroyed(
        () => bootstrap(runtimeEnv, false),
        [tenantRole, ...roles],
      );
    } finally {
      absent.mockRestore();
    }
  });

  it("destroys every acquired source when platform system preflight fails", async () => {
    const preflight = jest
      .spyOn(platformScope, "withPlatformScope")
      .mockRejectedValue(new Error("Platform system actor unavailable"));
    try {
      await expectDestroyed(
        () => bootstrap(runtimeEnv, false),
        [tenantRole, ...roles],
      );
    } finally {
      preflight.mockRestore();
    }
  });

  it("destroys every acquired source when Nest creation fails", async () => {
    const create = jest
      .spyOn(NestFactory, "create")
      .mockRejectedValue(new Error("Nest creation failed"));
    try {
      await expectDestroyed(
        () => bootstrap(runtimeEnv, false),
        [tenantRole, ...roles],
      );
    } finally {
      create.mockRestore();
    }
  });

  it("owns all four sources until normal Nest shutdown", async () => {
    const app = await bootstrap(runtimeEnv, false);
    try {
      await app.init();
      await request(app.getHttpServer())
        .get("/api/v1/staff/context/tenants")
        .expect(401);
      await request(app.getHttpServer()).get("/api/v1/staff/users").expect(401);
      await request(app.getHttpServer())
        .get("/api/v1/staff/administration/access")
        .expect(401);
      await request(app.getHttpServer()).get("/api/v1/customers").expect(401);
      await request(app.getHttpServer()).get("/api/v1/vehicles").expect(401);
      await request(app.getHttpServer()).get("/api/v1/templates").expect(401);
      await request(app.getHttpServer()).get("/api/v1/audit").expect(401);
    } finally {
      await expectDestroyed(() => app.close(), [tenantRole, ...roles], false);
    }
  });
});

async function expectDestroyed(
  work: () => Promise<unknown>,
  roles: string[],
  rejects = true,
): Promise<void> {
  const destroyed: string[] = [];
  const original = DataSource.prototype.destroy;
  const spy = jest
    .spyOn(DataSource.prototype, "destroy")
    .mockImplementation(function (this: DataSource) {
      const url =
        this.options.type === "postgres" ? this.options.url : undefined;
      if (typeof url === "string")
        destroyed.push(decodeURIComponent(new URL(url).username));
      return original.call(this);
    });
  try {
    if (rejects) await expect(work()).rejects.toThrow();
    else await expect(work()).resolves.toBeUndefined();
  } finally {
    spy.mockRestore();
  }
  expect(destroyed.sort()).toEqual([...roles].sort());
}
