import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { DataSource } from "typeorm";
import { DEFAULT_ROLE_GRANTS } from "../../src/domain/permissions/catalog";

export type FixtureTenant = {
  id: string;
  actor: string;
  location: string;
  otherLocation: string;
  adminRole: string;
  customRole: string;
  readerActor: string;
};

// Disposable schema and uniquely named cluster role. The supplied test user must
// own its test schema and be allowed to create and drop roles.
export async function createTwoTenantFixture(url: string) {
  const suffix = randomBytes(8).toString("hex");
  const schema = `ge012_${suffix}`,
    role = `ge012_role_${suffix}`;
  const db = new DataSource({ type: "postgres", url });
  await db.initialize();
  const owner = db.createQueryRunner();
  await owner.connect();
  let roleCreated = false;
  let pool: Pool | undefined;
  const cleanup = async () => {
    if (pool) await pool.end();
    if (roleCreated) await owner.query(`DROP OWNED BY ${role}`);
    await owner.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    if (roleCreated) await owner.query(`DROP ROLE ${role}`);
    await owner.release();
    await db.destroy();
  };
  try {
    await owner.query(`CREATE SCHEMA ${schema}`);
    await owner.query(`SET search_path TO ${schema}`);
    execFileSync(
      process.execPath,
      [
        "node_modules/typeorm/cli.js",
        "migration:run",
        "-d",
        "dist/adapters/persistence/data-source.js",
      ],
      {
        env: {
          ...process.env,
          DATABASE_URL: url,
          PGOPTIONS: `-c search_path=${schema}`,
        },
        stdio: "pipe",
      },
    );
    const system = (
      await owner.query("SELECT id FROM actor WHERE system_key='system'")
    )[0].id as string;
    const fixtureTime = new Date().toISOString();
    await owner.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.request_id',$2,false),set_config('app.event_time',$3,false),set_config('app.action','fixture',false)",
      [system, randomUUID(), fixtureTime],
    );
    const createTenant = async (label: string): Promise<FixtureTenant> => {
      await owner.startTransaction();
      try {
        await owner.query("SELECT set_config('app.tenant_id','',true)");
        const id = (
          await owner.query(
            "INSERT INTO tenant (name,status,default_locale,created_at,created_by) VALUES ($1,'active','en',$3,$2) RETURNING id",
            [label, system, fixtureTime],
          )
        )[0].id as string;
        await owner.query("SELECT set_config('app.tenant_id',$1,true)", [id]);
        const user = (
          await owner.query(
            "INSERT INTO app_user (login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ($1,'fixture-hash',false,'active',$3,$2) RETURNING id",
            [`fixture-${label}`, system, fixtureTime],
          )
        )[0].id;
        const actor = (
          await owner.query(
            "INSERT INTO actor (kind,app_user_id,created_at) VALUES ('tenant_user',$1,$2) RETURNING id",
            [user, fixtureTime],
          )
        )[0].id as string;
        const membership = (
          await owner.query(
            "INSERT INTO tenant_membership (tenant_id,user_id,display_name,status,created_at,created_by) VALUES ($1,$2,$3,'active',$5,$4) RETURNING id",
            [id, user, label, system, fixtureTime],
          )
        )[0].id;
        const adminRole = (
          await owner.query(
            "INSERT INTO tenant_role (tenant_id,name,protected_admin,status,created_at,created_by) VALUES ($1,'Tenant Admin',true,'active',$3,$2) RETURNING id",
            [id, system, fixtureTime],
          )
        )[0].id as string;
        for (const key of DEFAULT_ROLE_GRANTS["Tenant Admin"])
          await owner.query(
            "INSERT INTO role_permission (tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,$5,$4)",
            [id, adminRole, key, system, fixtureTime],
          );
        await owner.query(
          "INSERT INTO membership_role (tenant_id,membership_id,role_id,created_at,created_by) VALUES ($1,$2,$3,$5,$4)",
          [id, membership, adminRole, system, fixtureTime],
        );
        const locations = await owner.query(
          "INSERT INTO location (tenant_id,name,status,created_at,created_by) VALUES ($1,'primary','active',$3,$2),($1,'other','active',$3,$2) RETURNING id",
          [id, system, fixtureTime],
        );
        await owner.query(
          "INSERT INTO membership_location (tenant_id,membership_id,location_id,created_at,created_by) VALUES ($1,$2,$3,$5,$4)",
          [id, membership, locations[0].id, system, fixtureTime],
        );
        const customRole = (
          await owner.query(
            "INSERT INTO tenant_role (tenant_id,name,protected_admin,status,created_at,created_by) VALUES ($1,'Custom',false,'active',$3,$2) RETURNING id",
            [id, system, fixtureTime],
          )
        )[0].id as string;
        const readerUser = (
          await owner.query(
            "INSERT INTO app_user (login_name,password_hash,must_change_password,status,created_at,created_by) VALUES ($1,'fixture-hash',false,'active',$3,$2) RETURNING id",
            [`reader-${label}`, system, fixtureTime],
          )
        )[0].id;
        const readerActor = (
          await owner.query(
            "INSERT INTO actor (kind,app_user_id,created_at) VALUES ('tenant_user',$1,$2) RETURNING id",
            [readerUser, fixtureTime],
          )
        )[0].id as string;
        const readerMember = (
          await owner.query(
            "INSERT INTO tenant_membership (tenant_id,user_id,display_name,status,created_at,created_by) VALUES ($1,$2,'Reader','active',$4,$3) RETURNING id",
            [id, readerUser, system, fixtureTime],
          )
        )[0].id;
        await owner.query(
          "INSERT INTO membership_location (tenant_id,membership_id,location_id,created_at,created_by) VALUES ($1,$2,$3,$5,$4)",
          [id, readerMember, locations[0].id, system, fixtureTime],
        );
        await owner.query(
          "INSERT INTO membership_role (tenant_id,membership_id,role_id,created_at,created_by) VALUES ($1,$2,$3,$5,$4)",
          [id, readerMember, customRole, system, fixtureTime],
        );
        await owner.commitTransaction();
        return {
          id,
          actor,
          location: locations[0].id,
          otherLocation: locations[1].id,
          adminRole,
          customRole,
          readerActor,
        };
      } catch (error) {
        await owner.rollbackTransaction();
        throw error;
      }
    };
    const a = await createTenant("A"),
      b = await createTenant("B");
    execFileSync(
      process.execPath,
      ["dist/adapters/persistence/provision-tenant-role.js"],
      {
        env: {
          ...process.env,
          DATABASE_URL: url,
          PGOPTIONS: `-c search_path=${schema}`,
          TENANT_DB_ROLE: role,
          TENANT_DB_PASSWORD: "TestOnlyPassword1234",
        },
        stdio: "pipe",
      },
    );
    roleCreated = true;
    const login = new URL(url);
    login.username = role;
    login.password = "TestOnlyPassword1234";
    pool = new Pool({
      connectionString: login.toString(),
      options: `-c search_path=${schema}`,
      max: 2,
    });
    return { owner, pool, a, b, schema, system, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
export type TwoTenantFixture = Awaited<
  ReturnType<typeof createTwoTenantFixture>
>;
