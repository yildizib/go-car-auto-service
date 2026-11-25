import { EntityManager } from "typeorm";
import { ActorEntity } from "../orm/actor.entity";
import { AppUserEntity } from "../orm/app-user.entity";
import { AuthSessionEntity } from "../orm/auth-session.entity";
import { ScopedDataSource } from "../orm/runtime-sources";
import {
  StaffAuthAudit,
  StaffAuthStore,
  StaffAuthTransaction,
  StaffSession,
  StaffUser,
} from "../../../ports/staff-auth/store";
import {
  staffRepository,
  staffStatement,
  withStaffTransaction,
} from "./orm-scope";

function user(row: Record<string, unknown>): StaffUser {
  return {
    id: row.user_id as string,
    actorId: row.actor_id as string,
    loginName: row.login_name as string,
    passwordHash: row.password_hash as string,
    status: row.status as string,
    mustChangePassword: row.must_change_password as boolean,
    tempPasswordExpiresAt: row.temp_password_expires_at as Date | null,
  };
}
const userFields = [
  "u.id AS user_id",
  "a.id AS actor_id",
  "u.login_name AS login_name",
  "u.password_hash AS password_hash",
  "u.status AS status",
  "u.must_change_password AS must_change_password",
  "u.temp_password_expires_at AS temp_password_expires_at",
];
class OrmStaffTransaction implements StaffAuthTransaction {
  constructor(private readonly manager: EntityManager) {}
  private async hasActiveMembership(userId: string): Promise<boolean> {
    const row = await staffRepository(this.manager, AppUserEntity)
      .createQueryBuilder("u")
      .select("staff_has_active_membership(u.id)", "allowed")
      .where("u.id=:userId", { userId })
      .getRawOne<{ allowed: boolean }>();
    return row?.allowed === true;
  }
  async userByLogin(login: string): Promise<StaffUser | null> {
    const row = await staffRepository(this.manager, AppUserEntity)
      .createQueryBuilder("u")
      .select(userFields)
      .innerJoin(
        ActorEntity,
        "a",
        "a.app_user_id=u.id AND a.kind='tenant_user'",
      )
      .where("u.login_name=:login", { login })
      .andWhere("staff_has_active_membership(u.id)")
      .setLock("pessimistic_write", undefined, ["u"])
      .getRawOne();
    return row && (await this.hasActiveMembership(row.user_id))
      ? user(row)
      : null;
  }
  async sessionByHash(
    kind: "access" | "refresh",
    hash: string,
  ): Promise<StaffSession | null> {
    const column =
      kind === "access" ? "s.access_token_hash" : "s.refresh_token_hash";
    const row = await staffRepository(this.manager, AuthSessionEntity)
      .createQueryBuilder("s")
      .select([
        ...userFields,
        "s.id AS session_id",
        "s.expires_at AS expires_at",
        "s.access_expires_at AS access_expires_at",
        "s.revoked_at AS revoked_at",
      ])
      .innerJoin(AppUserEntity, "u", "u.id=s.user_id")
      .innerJoin(
        ActorEntity,
        "a",
        "a.app_user_id=u.id AND a.kind='tenant_user'",
      )
      .where(`${column}=:hash`, { hash })
      .andWhere("staff_has_active_membership(u.id)")
      .setLock("pessimistic_write", undefined, ["s", "u"])
      .getRawOne();
    return row && (await this.hasActiveMembership(row.user_id))
      ? {
          id: row.session_id,
          user: user(row),
          expiresAt: row.expires_at,
          accessExpiresAt: row.access_expires_at,
          revokedAt: row.revoked_at,
        }
      : null;
  }
  async context(
    actor: string,
    request: string,
    action: string,
    instant: Date,
  ): Promise<void> {
    await staffStatement(this.manager, "context", [
      actor,
      request,
      action,
      instant.toISOString(),
    ]);
  }
  async recordAuthentication(actor: string, request: string): Promise<void> {
    await staffStatement(this.manager, "success", [actor, request]);
  }
  async createSession(
    userId: string,
    accessHash: string,
    refreshHash: string,
    accessExpiresAt: Date,
    expiresAt: Date,
    actor: string,
    at: Date,
  ): Promise<void> {
    await staffRepository(this.manager, AuthSessionEntity).insert({
      userId,
      accessTokenHash: accessHash,
      refreshTokenHash: refreshHash,
      accessExpiresAt,
      expiresAt,
      createdAt: at,
      createdBy: actor,
    });
  }
  async rotateSession(
    id: string,
    accessHash: string,
    refreshHash: string,
    accessExpiresAt: Date,
    actor: string,
    at: Date,
  ): Promise<void> {
    await staffRepository(this.manager, AuthSessionEntity).update(
      { id },
      {
        accessTokenHash: accessHash,
        refreshTokenHash: refreshHash,
        accessExpiresAt,
        updatedAt: at,
        updatedBy: actor,
        version: () => '"version" + 1',
      },
    );
  }
  async changePassword(
    id: string,
    hash: string,
    actor: string,
    at: Date,
  ): Promise<void> {
    await staffRepository(this.manager, AppUserEntity).update(
      { id },
      {
        passwordHash: hash,
        mustChangePassword: false,
        tempPasswordExpiresAt: null,
        updatedAt: at,
        updatedBy: actor,
        version: () => '"version" + 1',
      },
    );
  }
  async revokeOtherSessions(
    userId: string,
    exceptId: string,
    actor: string,
    at: Date,
  ): Promise<void> {
    await staffRepository(this.manager, AuthSessionEntity)
      .createQueryBuilder()
      .update()
      .set({
        revokedAt: at,
        updatedAt: at,
        updatedBy: actor,
        version: () => '"version" + 1',
      })
      .where("user_id=:userId AND id<>:exceptId AND revoked_at IS NULL", {
        userId,
        exceptId,
      })
      .execute();
  }
  async revokeSession(id: string, actor: string, at: Date): Promise<void> {
    await staffRepository(this.manager, AuthSessionEntity).update(
      { id },
      {
        revokedAt: at,
        updatedAt: at,
        updatedBy: actor,
        version: () => '"version" + 1',
      },
    );
  }
}
export class OrmStaffAuthStore implements StaffAuthStore {
  constructor(
    private readonly source: ScopedDataSource<"staff">,
    private readonly expectedRole: string,
  ) {}
  transaction<T>(work: (tx: StaffAuthTransaction) => Promise<T>): Promise<T> {
    return withStaffTransaction(this.source, this.expectedRole, (manager) =>
      work(new OrmStaffTransaction(manager)),
    );
  }
}
export class OrmStaffAuthAudit implements StaffAuthAudit {
  constructor(
    private readonly source: ScopedDataSource<"staff">,
    private readonly expectedRole: string,
    private readonly systemActorId: string,
  ) {}
  async record(
    action: "auth.success" | "auth.failure",
    actorId: string | null,
    requestId: string,
  ): Promise<void> {
    if (action === "auth.success" && !actorId)
      throw new Error("Verified actor required");
    await withStaffTransaction(
      this.source,
      this.expectedRole,
      async (manager) => {
        await staffStatement(manager, "eventTime", [new Date().toISOString()]);
        await staffStatement(manager, "audit", [
          actorId ?? this.systemActorId,
          action,
          requestId,
        ]);
      },
    );
  }
}
