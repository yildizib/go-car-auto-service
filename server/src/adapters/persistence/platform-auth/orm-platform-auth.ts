import { EntityManager } from "typeorm";
import {
  PlatformOperation,
  PlatformOperationArgs,
  PlatformOperationRows,
  PlatformTransaction,
  PlatformTransactionPort,
} from "../../../ports/platform-auth/platform-auth";
import { PlatformAdminEntity } from "../orm/platform-admin.entity";
import { PlatformMfaChallengeEntity } from "../orm/platform-mfa-challenge.entity";
import { PlatformSessionEntity } from "../orm/platform-session.entity";
import { ScopedDataSource } from "../orm/runtime-sources";
import {
  PlatformAuthActorEntity,
  withPlatformScope,
  getPlatformRepository,
  setPlatformEventTime,
  setPlatformActor,
  recordPlatformAuthEvent,
} from "./orm-platform-scope";

export class OrmPlatformAuth implements PlatformTransactionPort {
  constructor(
    private readonly source: ScopedDataSource<"platform">,
    private readonly role: string,
    private readonly clock: () => Date = () => new Date(),
  ) {}
  async run<T>(
    requestId: string,
    action: string,
    body: (tx: PlatformTransaction, time: Date, system: string) => Promise<T>,
  ): Promise<T> {
    return withPlatformScope(
      this.source,
      this.role,
      requestId,
      action,
      this.clock,
      async (manager, system, time) => {
        const tx: PlatformTransaction = {
          query: async <K extends PlatformOperation>(
            operation: K,
            values: PlatformOperationArgs[K],
          ) => ({
            rows: (await execute(
              manager,
              operation,
              values,
            )) as PlatformOperationRows[K][],
          }),
          freshTime: async () => {
            const now = this.clock();
            await setPlatformEventTime(manager, now);
            return now;
          },
          setActor: (actor) => setPlatformActor(manager, actor),
          event: (actor, event, id) =>
            recordPlatformAuthEvent(manager, actor, event, id),
        };
        return body(tx, time, system);
      },
    );
  }
}

async function execute(
  manager: EntityManager,
  op: PlatformOperation,
  v: PlatformOperationArgs[PlatformOperation],
): Promise<unknown[]> {
  const increment = () => '"version" + 1';
  switch (op) {
    case "lockAccount":
      return getPlatformRepository(manager, PlatformAdminEntity)
        .createQueryBuilder("p")
        .innerJoin(PlatformAuthActorEntity, "a", "a.platform_admin_id = p.id")
        .select([
          "p.id AS id",
          "p.password_hash AS password_hash",
          "p.status AS status",
          "p.mfa_secret_ciphertext AS mfa_secret_ciphertext",
          "p.mfa_locked_until AS mfa_locked_until",
          "p.password_locked_until AS password_locked_until",
          "p.password_failures AS password_failures",
          "a.id AS actor_id",
        ])
        .where("p.login_name = :login", { login: v[0] })
        .setLock("pessimistic_write", undefined, ["p"])
        .getRawMany();
    case "lockChallenge": {
      // The initial lookup only selects the lock target. Recheck the token
      // under the admin lock before using any challenge data.
      const candidate = await getPlatformRepository(
        manager,
        PlatformMfaChallengeEntity,
      )
        .createQueryBuilder("candidate")
        .select("candidate.platform_admin_id", "admin_id")
        .where("candidate.challenge_token_hash = :token", { token: v[0] })
        .getRawOne<{ admin_id: string }>();
      if (!candidate) return [];
      const lockedAdmin = await getPlatformRepository(
        manager,
        PlatformAdminEntity,
      )
        .createQueryBuilder("admin")
        .select("admin.id")
        .where("admin.id = :id", { id: candidate.admin_id })
        .setLock("pessimistic_write", undefined, ["admin"])
        .getOne();
      if (!lockedAdmin) return [];
      return getPlatformRepository(manager, PlatformMfaChallengeEntity)
        .createQueryBuilder("ch")
        .innerJoin(PlatformAdminEntity, "p", "p.id = ch.platform_admin_id")
        .innerJoin(PlatformAuthActorEntity, "a", "a.platform_admin_id = p.id")
        .select([
          "ch.id AS challenge_id",
          "ch.expires_at AS challenge_expires",
          "ch.consumed_at AS consumed_at",
          "ch.failed_attempts AS failed_attempts",
          "p.id AS id",
          "p.status AS status",
          "p.mfa_secret_ciphertext AS mfa_secret_ciphertext",
          "p.mfa_secret_nonce AS mfa_secret_nonce",
          "p.mfa_secret_tag AS mfa_secret_tag",
          "p.mfa_last_step AS mfa_last_step",
          "p.mfa_failures AS mfa_failures",
          "p.mfa_locked_until AS mfa_locked_until",
          "p.password_locked_until AS password_locked_until",
          "a.id AS actor_id",
        ])
        .where(
          "ch.challenge_token_hash = :token AND ch.platform_admin_id = :adminId",
          { token: v[0], adminId: lockedAdmin.id },
        )
        .setLock("pessimistic_write", undefined, ["ch"])
        .getRawMany();
    }
    case "lockRefreshSession":
    case "findAccessSession":
    case "lockAccessSession": {
      const query = getPlatformRepository(manager, PlatformSessionEntity)
        .createQueryBuilder("s")
        .innerJoin(PlatformAdminEntity, "p", "p.id = s.platform_admin_id")
        .innerJoin(PlatformAuthActorEntity, "a", "a.platform_admin_id = p.id")
        .select([
          ...(op === "lockRefreshSession"
            ? ["s.id AS session_id"]
            : [op === "lockAccessSession" ? "s.id AS id" : "p.id AS id"]),
          "s.expires_at AS expires_at",
          ...(op === "lockRefreshSession"
            ? []
            : ["s.access_expires_at AS access_expires_at"]),
          "s.revoked_at AS revoked_at",
          ...(op === "findAccessSession" ? ["p.login_name AS login_name"] : []),
          "p.status AS status",
          "p.id AS admin_id",
          "a.id AS actor_id",
        ])
        .where(
          op === "lockRefreshSession"
            ? "s.refresh_token_hash = :token"
            : "s.access_token_hash = :token",
          { token: v[0] },
        );
      // The unlocked lookup identifies a lock target only; authorization uses
      // the reselected token/session after the admin lock has been acquired.
      const candidate = await getPlatformRepository(
        manager,
        PlatformSessionEntity,
      )
        .createQueryBuilder("candidate")
        .select("candidate.platform_admin_id", "admin_id")
        .where(
          op === "lockRefreshSession"
            ? "candidate.refresh_token_hash = :token"
            : "candidate.access_token_hash = :token",
          { token: v[0] },
        )
        .getRawOne<{ admin_id: string }>();
      if (!candidate) return [];
      const lockedAdmin = await getPlatformRepository(
        manager,
        PlatformAdminEntity,
      )
        .createQueryBuilder("admin")
        .select(["admin.id", "admin.status"])
        .where("admin.id = :id", { id: candidate.admin_id })
        .setLock("pessimistic_read", undefined, ["admin"])
        .getOne();
      if (!lockedAdmin) return [];
      query.andWhere("s.platform_admin_id = :adminId", {
        adminId: lockedAdmin.id,
      });
      query.setLock(
        op === "findAccessSession" ? "pessimistic_read" : "pessimistic_write",
        undefined,
        ["s"],
      );
      const rows: Array<{ status: string }> = await query.getRawMany();
      for (const row of rows) row.status = lockedAdmin.status;
      return rows;
    }
    case "recordPasswordFailure": {
      const [id, failures, locked, time, actor] =
        v as PlatformOperationArgs["recordPasswordFailure"];
      await getPlatformRepository(manager, PlatformAdminEntity)
        .createQueryBuilder()
        .update()
        .set({
          passwordFailures: failures,
          passwordLockedUntil: locked ? new Date(locked) : null,
          updatedAt: new Date(time),
          updatedBy: actor,
          version: increment,
        })
        .where("id = :id", { id })
        .execute();
      break;
    }
    case "clearPasswordFailures": {
      const [id, time, actor] =
        v as PlatformOperationArgs["clearPasswordFailures"];
      await getPlatformRepository(manager, PlatformAdminEntity)
        .createQueryBuilder()
        .update()
        .set({
          passwordFailures: 0,
          passwordLockedUntil: null,
          updatedAt: new Date(time),
          updatedBy: actor,
          version: increment,
        })
        .where("id = :id", { id })
        .execute();
      break;
    }
    case "recordMfaFailure": {
      const [id, failures, locked, time, actor] =
        v as PlatformOperationArgs["recordMfaFailure"];
      await getPlatformRepository(manager, PlatformAdminEntity)
        .createQueryBuilder()
        .update()
        .set({
          mfaFailures: failures,
          mfaLockedUntil: locked ? new Date(locked) : null,
          updatedAt: new Date(time),
          updatedBy: actor,
          version: increment,
        })
        .where("id = :id", { id })
        .execute();
      break;
    }
    case "acceptMfa": {
      const [id, step, time, actor] = v as PlatformOperationArgs["acceptMfa"];
      await getPlatformRepository(manager, PlatformAdminEntity)
        .createQueryBuilder()
        .update()
        .set({
          mfaFailures: 0,
          mfaLockedUntil: null,
          mfaLastStep: step,
          updatedAt: new Date(time),
          updatedBy: actor,
          version: increment,
        })
        .where("id = :id", { id })
        .execute();
      break;
    }
    case "createChallenge": {
      const [admin, hash, expiry, time, actor] =
        v as PlatformOperationArgs["createChallenge"];
      await getPlatformRepository(manager, PlatformMfaChallengeEntity)
        .createQueryBuilder()
        .insert()
        .values({
          platformAdminId: admin,
          challengeTokenHash: hash,
          expiresAt: new Date(expiry),
          createdAt: new Date(time),
          createdBy: actor,
        })
        .execute();
      break;
    }
    case "recordChallengeFailure": {
      const [id, time, actor] =
        v as PlatformOperationArgs["recordChallengeFailure"];
      await getPlatformRepository(manager, PlatformMfaChallengeEntity)
        .createQueryBuilder()
        .update()
        .set({
          failedAttempts: () => '"failed_attempts" + 1',
          updatedAt: new Date(time),
          updatedBy: actor,
          version: increment,
        })
        .where("id = :id", { id })
        .execute();
      break;
    }
    case "consumeChallenge": {
      const [id, time, actor] = v as PlatformOperationArgs["consumeChallenge"];
      await getPlatformRepository(manager, PlatformMfaChallengeEntity)
        .createQueryBuilder()
        .update()
        .set({
          consumedAt: new Date(time),
          updatedAt: new Date(time),
          updatedBy: actor,
          version: increment,
        })
        .where("id = :id", { id })
        .execute();
      break;
    }
    case "createSession": {
      const [admin, refresh, access, accessExpiry, expiry, time, actor] =
        v as PlatformOperationArgs["createSession"];
      await getPlatformRepository(manager, PlatformSessionEntity)
        .createQueryBuilder()
        .insert()
        .values({
          platformAdminId: admin,
          refreshTokenHash: refresh,
          accessTokenHash: access,
          accessExpiresAt: new Date(accessExpiry),
          expiresAt: new Date(expiry),
          createdAt: new Date(time),
          createdBy: actor,
        })
        .execute();
      break;
    }
    case "rotateSession": {
      const [id, access, refresh, expiry, time, actor] =
        v as PlatformOperationArgs["rotateSession"];
      await getPlatformRepository(manager, PlatformSessionEntity)
        .createQueryBuilder()
        .update()
        .set({
          accessTokenHash: access,
          refreshTokenHash: refresh,
          accessExpiresAt: new Date(expiry),
          updatedAt: new Date(time),
          updatedBy: actor,
          version: increment,
        })
        .where("id = :id", { id })
        .execute();
      break;
    }
    case "revokeSession": {
      const [id, time, actor] = v as PlatformOperationArgs["revokeSession"];
      await getPlatformRepository(manager, PlatformSessionEntity)
        .createQueryBuilder()
        .update()
        .set({
          revokedAt: new Date(time),
          updatedAt: new Date(time),
          updatedBy: actor,
          version: increment,
        })
        .where("id = :id", { id })
        .execute();
      break;
    }
  }
  return [];
}
