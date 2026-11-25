import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  encryptSecret,
  hashPassword,
} from "../../../domain/platform-auth/crypto";

export type PlatformOperatorInput = {
  action: "bootstrap" | "rotate";
  login: string;
  password?: string;
  totpSecretBase64: string;
};
function secretFromBase64(value: string): Buffer {
  if (
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      value,
    )
  )
    throw new Error("Invalid operator input");
  const result = Buffer.from(value, "base64");
  if (
    result.length < 20 ||
    result.length > 64 ||
    result.toString("base64") !== value
  )
    throw new Error("Invalid operator input");
  return result;
}
/** Offline only, using a separately controlled schema-owner connection. */
export async function provisionPlatformAdmin(
  pool: Pool,
  key: Buffer,
  input: PlatformOperatorInput,
): Promise<void> {
  if (
    key.length !== 32 ||
    !input ||
    !["bootstrap", "rotate"].includes(input.action) ||
    typeof input.login !== "string" ||
    !input.login.trim() ||
    input.login.length > 256 ||
    typeof input.totpSecretBase64 !== "string"
  )
    throw new Error("Invalid operator input");
  if (
    input.action === "bootstrap" &&
    (typeof input.password !== "string" ||
      input.password.length < 12 ||
      input.password.length > 1024)
  )
    throw new Error("Invalid operator input");
  const secret = secretFromBase64(input.totpSecretBase64);
  const encrypted = encryptSecret(secret, key);
  secret.fill(0);
  const passwordHash =
    input.action === "bootstrap" ? await hashPassword(input.password!) : null;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const owner = (
      await client.query(
        `SELECT r.rolsuper OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relname='platform_admin' AND pg_has_role(current_user,c.relowner,'USAGE')) AS authorized FROM pg_roles r WHERE r.rolname=current_user`,
      )
    ).rows[0]?.authorized;
    if (!owner) throw new Error("Operator database role required");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('go-electric-platform-enrollment',0))",
    );
    const system = (
      await client.query(
        "SELECT id FROM actor WHERE kind='system' AND system_key='system'",
      )
    ).rows[0]?.id;
    if (!system) throw new Error("System actor unavailable");
    const now = new Date().toISOString();
    await client.query(
      "SELECT set_config('app.actor_id',$1,true),set_config('app.request_id',$2,true),set_config('app.event_time',$3,true),set_config('app.action',$4,true),set_config('app.tenant_id','',true)",
      [
        system,
        randomUUID(),
        now,
        input.action === "bootstrap"
          ? "platform.admin.bootstrap"
          : "platform.mfa.rotate",
      ],
    );
    if (input.action === "bootstrap") {
      if ((await client.query("SELECT 1 FROM platform_admin LIMIT 1")).rowCount)
        throw new Error("Platform bootstrap already completed");
      const admin = (
        await client.query(
          "INSERT INTO platform_admin(login_name,password_hash,status,mfa_secret_ciphertext,mfa_secret_nonce,mfa_secret_tag,created_at,created_by) VALUES ($1,$2,'active',$3,$4,$5,$6,$7) RETURNING id",
          [
            input.login,
            passwordHash,
            encrypted.ciphertext,
            encrypted.nonce,
            encrypted.tag,
            now,
            system,
          ],
        )
      ).rows[0].id;
      await client.query(
        "INSERT INTO actor(kind,platform_admin_id,created_at) VALUES ('platform_admin',$1,$2)",
        [admin, now],
      );
    } else {
      const admin = (
        await client.query(
          "SELECT id FROM platform_admin WHERE login_name=$1 AND status='active' FOR UPDATE",
          [input.login],
        )
      ).rows[0]?.id;
      if (!admin) throw new Error("Platform identity unavailable");
      await client.query(
        "UPDATE platform_admin SET mfa_secret_ciphertext=$2,mfa_secret_nonce=$3,mfa_secret_tag=$4,mfa_last_step=NULL,mfa_failures=0,mfa_locked_until=NULL,updated_at=$5,updated_by=$6,version=version+1 WHERE id=$1",
        [
          admin,
          encrypted.ciphertext,
          encrypted.nonce,
          encrypted.tag,
          now,
          system,
        ],
      );
      await client.query(
        "UPDATE platform_session SET revoked_at=$2,updated_at=$2,updated_by=$3,version=version+1 WHERE platform_admin_id=$1 AND revoked_at IS NULL",
        [admin, now, system],
      );
      await client.query(
        "UPDATE platform_mfa_challenge SET consumed_at=$2,updated_at=$2,updated_by=$3,version=version+1 WHERE platform_admin_id=$1 AND consumed_at IS NULL",
        [admin, now, system],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release(true);
  }
}

if (require.main === module) {
  void (async () => {
    const url = process.env.DATABASE_URL,
      encodedKey = process.env.PLATFORM_MFA_KEY;
    if (!url || !encodedKey || !/^[A-Za-z0-9+/]{43}=$/.test(encodedKey))
      throw new Error("Configuration unavailable");
    const chunks: Buffer[] = [];
    let length = 0;
    for await (const chunk of process.stdin) {
      const data = Buffer.from(chunk);
      length += data.length;
      if (length > 8192) throw new Error("Input too large");
      chunks.push(data);
    }
    const input = JSON.parse(
      Buffer.concat(chunks).toString("utf8"),
    ) as PlatformOperatorInput;
    const key = Buffer.from(encodedKey, "base64");
    if (key.length !== 32 || key.toString("base64") !== encodedKey)
      throw new Error("Configuration unavailable");
    const pool = new Pool({ connectionString: url });
    try {
      await provisionPlatformAdmin(pool, key, input);
    } finally {
      key.fill(0);
      await pool.end();
    }
    console.log("Platform operator operation completed");
  })().catch(() => {
    console.error("Platform operator operation failed");
    process.exitCode = 1;
  });
}
