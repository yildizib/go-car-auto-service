import { randomUUID } from "node:crypto";
import { DataSource } from "typeorm";
import {
  encryptSecret,
  hashPassword,
} from "../../../domain/platform-auth/crypto";
import { ActorEntity } from "../orm/actor.entity";
import { PlatformAdminEntity } from "../orm/platform-admin.entity";
import { PlatformMfaChallengeEntity } from "../orm/platform-mfa-challenge.entity";
import { PlatformSessionEntity } from "../orm/platform-session.entity";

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
  source: DataSource,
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
  if (!source.isInitialized) throw new Error("Operator database unavailable");
  await source.transaction(async (manager) => {
    const owner = (
      (await manager.query(
        `SELECT r.rolsuper OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relname='platform_admin' AND pg_has_role(current_user,c.relowner,'USAGE')) AS authorized FROM pg_roles r WHERE r.rolname=current_user`,
      )) as Array<{ authorized?: boolean }>
    )[0]?.authorized;
    if (!owner) throw new Error("Operator database role required");
    await manager.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('go-electric-platform-enrollment',0))",
    );
    const system = await manager
      .getRepository(ActorEntity)
      .findOneBy({ kind: "system", systemKey: "system" });
    if (!system) throw new Error("System actor unavailable");
    const now = new Date().toISOString();
    await manager.query(
      "SELECT set_config('app.actor_id',$1,true),set_config('app.request_id',$2,true),set_config('app.event_time',$3,true),set_config('app.action',$4,true),set_config('app.tenant_id','',true)",
      [
        system.id,
        randomUUID(),
        now,
        input.action === "bootstrap"
          ? "platform.admin.bootstrap"
          : "platform.mfa.rotate",
      ],
    );
    if (input.action === "bootstrap") {
      const admins = manager.getRepository(PlatformAdminEntity);
      if (await admins.existsBy({}))
        throw new Error("Platform bootstrap already completed");
      const admin = await admins.save(
        admins.create({
          loginName: input.login,
          passwordHash: passwordHash!,
          status: "active",
          mfaSecretCiphertext: encrypted.ciphertext,
          mfaSecretNonce: encrypted.nonce,
          mfaSecretTag: encrypted.tag,
          createdAt: new Date(now),
          createdBy: system.id,
        }),
      );
      await manager.getRepository(ActorEntity).save(
        manager.getRepository(ActorEntity).create({
          kind: "platform_admin",
          appUserId: null,
          platformAdminId: admin.id,
          systemKey: null,
          createdAt: new Date(now),
        }),
      );
    } else {
      const admins = manager.getRepository(PlatformAdminEntity);
      const admin = await admins
        .createQueryBuilder("admin")
        .setLock("pessimistic_write")
        .where("admin.loginName = :login", { login: input.login })
        .andWhere("admin.status = :status", { status: "active" })
        .getOne();
      if (!admin) throw new Error("Platform identity unavailable");
      const time = new Date(now);
      await admins
        .createQueryBuilder()
        .update()
        .set({
          mfaSecretCiphertext: encrypted.ciphertext,
          mfaSecretNonce: encrypted.nonce,
          mfaSecretTag: encrypted.tag,
          mfaLastStep: null,
          mfaFailures: 0,
          mfaLockedUntil: null,
          updatedAt: time,
          updatedBy: system.id,
          version: () => '"version" + 1',
        })
        .where("id = :id", { id: admin.id })
        .execute();
      for (const [entity, field] of [
        [PlatformSessionEntity, "revokedAt"],
        [PlatformMfaChallengeEntity, "consumedAt"],
      ] as const)
        await manager
          .getRepository(entity)
          .createQueryBuilder()
          .update()
          .set({
            [field]: time,
            updatedAt: time,
            updatedBy: system.id,
            version: () => '"version" + 1',
          })
          .where("platform_admin_id = :id", { id: admin.id })
          .andWhere(
            `${field === "revokedAt" ? "revoked_at" : "consumed_at"} IS NULL`,
          )
          .execute();
    }
  });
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
    const source = new DataSource({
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
    });
    try {
      await source.initialize();
      await provisionPlatformAdmin(source, key, input);
    } finally {
      key.fill(0);
      if (source.isInitialized) await source.destroy();
    }
    console.log("Platform operator operation completed");
  })().catch(() => {
    console.error("Platform operator operation failed");
    process.exitCode = 1;
  });
}
