import "reflect-metadata";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { DataSource } from "typeorm";
import { decryptSecret } from "../src/domain/platform-auth/crypto";
import { provisionPlatformAdmin } from "../src/adapters/persistence/platform-auth/provision-platform-admin";

it("bootstraps once and rotates an enrolled factor while revoking sessions and challenges", async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL required");
  const schema = `ge105_operator_${randomBytes(6).toString("hex")}`;
  const db = new DataSource({ type: "postgres", url });
  await db.initialize();
  const q = db.createQueryRunner();
  await q.connect();
  let pool: Pool | undefined;
  try {
    await q.query(`CREATE SCHEMA ${schema}`);
    await q.query(`SET search_path TO ${schema}`);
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
    pool = new Pool({
      connectionString: url,
      options: `-c search_path=${schema}`,
    });
    const key = Buffer.alloc(32, 8),
      first = Buffer.alloc(20, 4),
      second = Buffer.alloc(20, 5);
    await provisionPlatformAdmin(pool, key, {
      action: "bootstrap",
      login: "platform",
      password: "a-strong-test-password",
      totpSecretBase64: first.toString("base64"),
    });
    await expect(
      provisionPlatformAdmin(pool, key, {
        action: "bootstrap",
        login: "another",
        password: "a-strong-test-password",
        totpSecretBase64: first.toString("base64"),
      }),
    ).rejects.toThrow("already completed");
    const admin = (
      await q.query("SELECT id FROM platform_admin WHERE login_name='platform'")
    )[0].id;
    const actor = (
      await q.query("SELECT id FROM actor WHERE platform_admin_id=$1", [admin])
    )[0].id;
    const now = new Date().toISOString();
    await q.query(
      "SELECT set_config('app.actor_id',$1,false),set_config('app.request_id',$2,false),set_config('app.event_time',$3,false),set_config('app.action','fixture',false)",
      [actor, randomUUID(), now],
    );
    await q.query(
      "INSERT INTO platform_session(platform_admin_id,refresh_token_hash,expires_at,created_at,created_by) VALUES ($1,'test-hash',$2,$3,$4)",
      [admin, new Date(Date.now() + 60000).toISOString(), now, actor],
    );
    await q.query(
      "INSERT INTO platform_mfa_challenge(platform_admin_id,challenge_token_hash,expires_at,created_at,created_by) VALUES ($1,'challenge-hash',$2,$3,$4)",
      [admin, new Date(Date.now() + 60000).toISOString(), now, actor],
    );
    await provisionPlatformAdmin(pool, key, {
      action: "rotate",
      login: "platform",
      totpSecretBase64: second.toString("base64"),
    });
    const row = (
      await q.query(
        "SELECT mfa_secret_ciphertext,mfa_secret_nonce,mfa_secret_tag,mfa_last_step FROM platform_admin WHERE id=$1",
        [admin],
      )
    )[0];
    expect(
      decryptSecret(
        row.mfa_secret_ciphertext,
        row.mfa_secret_nonce,
        row.mfa_secret_tag,
        key,
      ),
    ).toEqual(second);
    expect(row.mfa_last_step).toBeNull();
    expect(
      (
        await q.query(
          "SELECT revoked_at FROM platform_session WHERE platform_admin_id=$1",
          [admin],
        )
      )[0].revoked_at,
    ).not.toBeNull();
    expect(
      (
        await q.query(
          "SELECT consumed_at FROM platform_mfa_challenge WHERE platform_admin_id=$1",
          [admin],
        )
      )[0].consumed_at,
    ).not.toBeNull();
    const events = await q.query(
      "SELECT action,before_data,after_data FROM audit_event WHERE action IN ('platform.admin.bootstrap','platform.mfa.rotate')",
    );
    expect(events.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(events)).not.toContain("mfa_secret_ciphertext");
  } finally {
    if (pool) await pool.end();
    await q.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await q.release();
    await db.destroy();
  }
}, 30000);
