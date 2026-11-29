import "reflect-metadata";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { DataSource } from "typeorm";
import { decryptSecret } from "../src/domain/platform-auth/crypto";
import { ActorEntity } from "../src/adapters/persistence/orm/actor.entity";
import { PlatformAdminEntity } from "../src/adapters/persistence/orm/platform-admin.entity";
import { PlatformMfaChallengeEntity } from "../src/adapters/persistence/orm/platform-mfa-challenge.entity";
import { PlatformSessionEntity } from "../src/adapters/persistence/orm/platform-session.entity";
import { provisionPlatformAdmin } from "../src/adapters/persistence/platform-auth/provision-platform-admin";

it("bootstraps once and rotates an enrolled factor while revoking sessions and challenges", async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL required");
  const schema = `ge105_operator_${randomBytes(6).toString("hex")}`;
  const db = new DataSource({ type: "postgres", url });
  await db.initialize();
  const q = db.createQueryRunner();
  await q.connect();
  let source: DataSource | undefined, concurrent: DataSource | undefined;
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
    source = new DataSource({
      type: "postgres",
      url,
      entities: [
        ActorEntity,
        PlatformAdminEntity,
        PlatformSessionEntity,
        PlatformMfaChallengeEntity,
      ],
      synchronize: false,
      migrationsRun: false,
      migrations: [],
      extra: { options: `-c search_path=${schema}` },
    });
    await source.initialize();
    concurrent = new DataSource({
      type: "postgres",
      url,
      entities: [
        ActorEntity,
        PlatformAdminEntity,
        PlatformSessionEntity,
        PlatformMfaChallengeEntity,
      ],
      synchronize: false,
      migrationsRun: false,
      migrations: [],
      extra: { options: `-c search_path=${schema}` },
    });
    await concurrent.initialize();
    const key = Buffer.alloc(32, 8),
      first = Buffer.alloc(20, 4),
      second = Buffer.alloc(20, 5);
    const bootstrap = {
      action: "bootstrap" as const,
      login: "platform",
      password: "a-strong-test-password",
      totpSecretBase64: first.toString("base64"),
    };
    const enrollments = await Promise.allSettled([
      provisionPlatformAdmin(source, key, bootstrap),
      provisionPlatformAdmin(concurrent, key, {
        ...bootstrap,
        login: "other-platform",
      }),
    ]);
    expect(
      enrollments.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      enrollments.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);
    const enrolled = await q.query(
      "SELECT id,login_name FROM platform_admin ORDER BY id",
    );
    expect(enrolled).toHaveLength(1);
    const admin = enrolled[0].id;
    const login = enrolled[0].login_name as string;
    expect(
      await q.query("SELECT id FROM actor WHERE platform_admin_id=$1", [admin]),
    ).toHaveLength(1);
    await expect(
      provisionPlatformAdmin(source, key, {
        action: "bootstrap",
        login: "another",
        password: "a-strong-test-password",
        totpSecretBase64: first.toString("base64"),
      }),
    ).rejects.toThrow("already completed");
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
    const beforeFailedRotate = {
      admin: (
        await q.query(
          "SELECT mfa_secret_ciphertext,mfa_secret_nonce,mfa_secret_tag,mfa_last_step,version FROM platform_admin WHERE id=$1",
          [admin],
        )
      )[0],
      session: (
        await q.query(
          "SELECT revoked_at,version FROM platform_session WHERE platform_admin_id=$1",
          [admin],
        )
      )[0],
      challenge: (
        await q.query(
          "SELECT consumed_at,version FROM platform_mfa_challenge WHERE platform_admin_id=$1",
          [admin],
        )
      )[0],
      audit: (
        await q.query(
          "SELECT count(*)::text AS count FROM audit_event WHERE action='platform.mfa.rotate'",
        )
      )[0].count,
    };
    await q.query(`
      CREATE FUNCTION fail_operator_session_revoke() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'operator test rollback'; END $$;
    `);
    await q.query(`
      CREATE TRIGGER fail_operator_session_revoke
      BEFORE UPDATE OF revoked_at ON platform_session
      FOR EACH ROW EXECUTE FUNCTION fail_operator_session_revoke()
    `);
    await expect(
      provisionPlatformAdmin(source, key, {
        action: "rotate",
        login,
        totpSecretBase64: second.toString("base64"),
      }),
    ).rejects.toThrow("operator test rollback");
    await q.query(
      "DROP TRIGGER fail_operator_session_revoke ON platform_session",
    );
    await q.query("DROP FUNCTION fail_operator_session_revoke()");
    expect(
      (
        await q.query(
          "SELECT mfa_secret_ciphertext,mfa_secret_nonce,mfa_secret_tag,mfa_last_step,version FROM platform_admin WHERE id=$1",
          [admin],
        )
      )[0],
    ).toEqual(beforeFailedRotate.admin);
    expect(
      (
        await q.query(
          "SELECT revoked_at,version FROM platform_session WHERE platform_admin_id=$1",
          [admin],
        )
      )[0],
    ).toEqual(beforeFailedRotate.session);
    expect(
      (
        await q.query(
          "SELECT consumed_at,version FROM platform_mfa_challenge WHERE platform_admin_id=$1",
          [admin],
        )
      )[0],
    ).toEqual(beforeFailedRotate.challenge);
    expect(
      (
        await q.query(
          "SELECT count(*)::text AS count FROM audit_event WHERE action='platform.mfa.rotate'",
        )
      )[0].count,
    ).toBe(beforeFailedRotate.audit);
    await provisionPlatformAdmin(source, key, {
      action: "rotate",
      login,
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
        await q.query("SELECT version FROM platform_admin WHERE id=$1", [admin])
      )[0].version,
    ).toBe("2");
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
          "SELECT version FROM platform_session WHERE platform_admin_id=$1",
          [admin],
        )
      )[0].version,
    ).toBe("2");
    expect(
      (
        await q.query(
          "SELECT consumed_at FROM platform_mfa_challenge WHERE platform_admin_id=$1",
          [admin],
        )
      )[0].consumed_at,
    ).not.toBeNull();
    expect(
      (
        await q.query(
          "SELECT version FROM platform_mfa_challenge WHERE platform_admin_id=$1",
          [admin],
        )
      )[0].version,
    ).toBe("2");
    const events = await q.query(
      "SELECT action,before_data,after_data FROM audit_event WHERE action IN ('platform.admin.bootstrap','platform.mfa.rotate')",
    );
    expect(events.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(events)).not.toContain("mfa_secret_ciphertext");
  } finally {
    if (concurrent?.isInitialized) await concurrent.destroy();
    if (source?.isInitialized) await source.destroy();
    await q.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await q.release();
    await db.destroy();
  }
}, 30000);
