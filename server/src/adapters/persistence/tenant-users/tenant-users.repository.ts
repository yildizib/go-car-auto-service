import { StaffContextService } from "../../../application/staff-context/service";
import { hashPassword } from "../../../domain/staff-auth/password";
import {
  TenantUserConflict,
  TenantUserForbidden,
  TenantUserNotFound,
} from "../../../application/tenant-users/service";
import {
  TenantUsersPort,
  TenantUserSelection,
} from "../../../ports/tenant-users";
import { TenantMembershipEntity } from "../orm/tenant-membership.entity";
import { MembershipRoleEntity } from "../orm/membership-role.entity";
import { MembershipLocationEntity } from "../orm/membership-location.entity";
import { TenantRoleEntity } from "../orm/tenant-role.entity";
import { LocationEntity } from "../orm/location.entity";
import { ScopedDataSource } from "../orm/runtime-sources";
import {
  getVerifiedRepository,
  createTenantUserIdentity,
  resetTenantUserIdentity,
} from "../orm/tenant-scope";
import {
  hasOrmPermission,
  lockOrmTenantAdministration,
  ormPermissionWriteContext,
  setOrmGrant,
} from "../permissions/orm-permission-repository";
import { withStaffContextRead } from "../staff-context/read";
import { withStaffContextWrite } from "../staff-context/write";

export class OrmTenantUsers implements TenantUsersPort {
  constructor(
    private readonly context: StaffContextService,
    private readonly source: ScopedDataSource<"tenant">,
  ) {}

  async options(s: TenantUserSelection) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenantId,
      s.locationId,
      s.requestId,
      async (manager) => {
        if (!(await hasOrmPermission(manager, "user.manage")))
          throw new TenantUserForbidden();
        const roles = await getVerifiedRepository(manager, TenantRoleEntity)
          .createQueryBuilder("r")
          .select(["r.id", "r.name"])
          .where(
            "r.tenantId = :tenant AND r.status = 'active' AND r.deletedAt IS NULL",
            { tenant: s.tenantId },
          )
          .orderBy("r.id", "ASC")
          .getMany();
        const locations = await getVerifiedRepository(manager, LocationEntity)
          .createQueryBuilder("l")
          .select(["l.id", "l.name"])
          .where("l.tenantId = :tenant AND l.status = 'active'", {
            tenant: s.tenantId,
          })
          .orderBy("l.id", "ASC")
          .getMany();
        return {
          roles: roles.map(({ id, name }) => ({ id, name })),
          locations: locations.map(({ id, name }) => ({ id, name })),
        };
      },
    );
  }

  async create(
    s: TenantUserSelection,
    login: string,
    displayName: string,
    password: string,
  ) {
    try {
      return await withStaffContextWrite(
        this.context,
        this.source,
        s.token,
        s.tenantId,
        s.locationId,
        s.requestId,
        "user.create",
        async (manager) => {
          const ctx = await ormPermissionWriteContext(manager);
          await lockOrmTenantAdministration(manager, ctx.tenant);
          if (!(await hasOrmPermission(manager, "user.manage")))
            throw new TenantUserForbidden();
          return createTenantUserIdentity(
            manager,
            login,
            await hashPassword(password),
            new Date(ctx.eventTime.getTime() + 24 * 60 * 60 * 1000),
            displayName,
          );
        },
      );
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
      )
        throw new TenantUserConflict();
      throw error;
    }
  }

  async resetPassword(
    s: TenantUserSelection,
    id: string,
    version: string,
    password: string,
  ) {
    await withStaffContextWrite(
      this.context,
      this.source,
      s.token,
      s.tenantId,
      s.locationId,
      s.requestId,
      "user.credentials.reset",
      async (manager) => {
        const ctx = await ormPermissionWriteContext(manager);
        await lockOrmTenantAdministration(manager, ctx.tenant);
        if (!(await hasOrmPermission(manager, "user.manage")))
          throw new TenantUserForbidden();
        const member = await getVerifiedRepository(
          manager,
          TenantMembershipEntity,
        )
          .createQueryBuilder("m")
          .where("m.tenantId = :tenant AND m.id = :id", {
            tenant: ctx.tenant,
            id,
          })
          .setLock("pessimistic_write")
          .getOne();
        if (!member) throw new TenantUserNotFound();
        if (member.version !== version) throw new TenantUserConflict();
        if (
          !(await resetTenantUserIdentity(
            manager,
            id,
            await hashPassword(password),
            new Date(ctx.eventTime.getTime() + 24 * 60 * 60 * 1000),
          ))
        )
          throw new TenantUserConflict();
        const result = await getVerifiedRepository(
          manager,
          TenantMembershipEntity,
        )
          .createQueryBuilder()
          .update()
          .set({
            version: () => '"version" + 1',
            updatedAt: ctx.eventTime,
            updatedBy: ctx.actor,
          })
          .where("tenant_id = :tenant AND id = :id AND version = :version", {
            tenant: ctx.tenant,
            id,
            version,
          })
          .execute();
        if (result.affected !== 1) throw new TenantUserConflict();
      },
    );
  }

  async list(s: TenantUserSelection, limit: number, offset: number) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenantId,
      s.locationId,
      s.requestId,
      async (manager) => {
        if (!(await hasOrmPermission(manager, "user.manage")))
          throw new TenantUserForbidden();
        const rows = await getVerifiedRepository(
          manager,
          TenantMembershipEntity,
        )
          .createQueryBuilder("m")
          .select(["m.id", "m.displayName", "m.status", "m.version"])
          .where("m.tenantId = :tenant", { tenant: s.tenantId })
          .orderBy("m.id", "ASC")
          .take(limit)
          .skip(offset)
          .getMany();
        return rows.map(({ id, displayName, status, version }) => ({
          id,
          displayName,
          status,
          version,
        }));
      },
    );
  }

  async detail(s: TenantUserSelection, id: string) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenantId,
      s.locationId,
      s.requestId,
      async (manager) => {
        if (!(await hasOrmPermission(manager, "user.manage")))
          throw new TenantUserForbidden();
        const row = await getVerifiedRepository(manager, TenantMembershipEntity)
          .createQueryBuilder("m")
          .select(["m.id", "m.displayName", "m.status", "m.version"])
          .where("m.tenantId = :tenant AND m.id = :id", {
            tenant: s.tenantId,
            id,
          })
          .getOne();
        if (!row) throw new TenantUserNotFound();
        const roles = await getVerifiedRepository(manager, MembershipRoleEntity)
          .createQueryBuilder("g")
          .where(
            "g.tenantId = :tenant AND g.membershipId = :id AND g.deletedAt IS NULL",
            { tenant: s.tenantId, id },
          )
          .getMany();
        const locations = await getVerifiedRepository(
          manager,
          MembershipLocationEntity,
        )
          .createQueryBuilder("g")
          .where(
            "g.tenantId = :tenant AND g.membershipId = :id AND g.deletedAt IS NULL",
            { tenant: s.tenantId, id },
          )
          .getMany();
        return {
          id: row.id,
          displayName: row.displayName,
          status: row.status,
          version: row.version,
          roleIds: roles.map((g) => g.roleId),
          locationIds: locations.map((g) => g.locationId),
        };
      },
    );
  }

  async assign(
    s: TenantUserSelection,
    id: string,
    version: string,
    kind: "role" | "location",
    targetId: string,
    granted: boolean,
  ) {
    try {
      await withStaffContextWrite(
        this.context,
        this.source,
        s.token,
        s.tenantId,
        s.locationId,
        s.requestId,
        "user.assignment.update",
        async (manager) => {
          const ctx = await ormPermissionWriteContext(manager);
          await lockOrmTenantAdministration(manager, ctx.tenant);
          if (!(await hasOrmPermission(manager, "user.manage")))
            throw new TenantUserForbidden();
          const member = await getVerifiedRepository(
            manager,
            TenantMembershipEntity,
          )
            .createQueryBuilder("m")
            .where("m.tenantId = :tenant AND m.id = :id", {
              tenant: ctx.tenant,
              id,
            })
            .setLock("pessimistic_write")
            .getOne();
          if (!member) throw new TenantUserNotFound();
          if (member.version !== version) throw new TenantUserConflict();
          const target =
            kind === "role"
              ? await getVerifiedRepository(manager, TenantRoleEntity)
                  .createQueryBuilder("r")
                  .where(
                    "r.tenantId = :tenant AND r.id = :id AND r.status = 'active' AND r.deletedAt IS NULL",
                    { tenant: ctx.tenant, id: targetId },
                  )
                  .getOne()
              : await getVerifiedRepository(manager, LocationEntity)
                  .createQueryBuilder("l")
                  .where(
                    "l.tenantId = :tenant AND l.id = :id AND l.status = 'active'",
                    { tenant: ctx.tenant, id: targetId },
                  )
                  .getOne();
          if (!target) throw new TenantUserNotFound();
          if (!granted) {
            const existing =
              kind === "role"
                ? await getVerifiedRepository(manager, MembershipRoleEntity)
                    .createQueryBuilder("g")
                    .where(
                      "g.tenantId = :tenant AND g.membershipId = :id AND g.roleId = :target AND g.deletedAt IS NULL",
                      { tenant: ctx.tenant, id, target: targetId },
                    )
                    .getOne()
                : await getVerifiedRepository(manager, MembershipLocationEntity)
                    .createQueryBuilder("g")
                    .where(
                      "g.tenantId = :tenant AND g.membershipId = :id AND g.locationId = :target AND g.deletedAt IS NULL",
                      { tenant: ctx.tenant, id, target: targetId },
                    )
                    .getOne();
            if (!existing) throw new TenantUserNotFound();
          }
          await setOrmGrant(
            manager,
            kind === "role" ? "membershipRole" : "membershipLocation",
            id,
            targetId,
            granted,
          );
          const changed = await getVerifiedRepository(
            manager,
            TenantMembershipEntity,
          )
            .createQueryBuilder()
            .update()
            .set({
              version: () => '"version" + 1',
              updatedAt: ctx.eventTime,
              updatedBy: ctx.actor,
            })
            .where("tenant_id = :tenant AND id = :id AND version = :version", {
              tenant: ctx.tenant,
              id,
              version,
            })
            .execute();
          if (changed.affected !== 1) throw new TenantUserConflict();
        },
      );
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes("tenant requires an active administrator")
      )
        throw new TenantUserConflict();
      throw error;
    }
  }

  async update(
    s: TenantUserSelection,
    id: string,
    version: string,
    displayName: string,
    status: "active" | "inactive",
  ) {
    try {
      return await withStaffContextWrite(
        this.context,
        this.source,
        s.token,
        s.tenantId,
        s.locationId,
        s.requestId,
        "user.membership.update",
        async (manager) => {
          const ctx = await ormPermissionWriteContext(manager);
          await lockOrmTenantAdministration(manager, ctx.tenant);
          if (!(await hasOrmPermission(manager, "user.manage")))
            throw new TenantUserForbidden();
          const row = await getVerifiedRepository(
            manager,
            TenantMembershipEntity,
          )
            .createQueryBuilder("m")
            .where("m.tenantId = :tenant AND m.id = :id", {
              tenant: ctx.tenant,
              id,
            })
            .setLock("pessimistic_write")
            .getOne();
          if (!row) throw new TenantUserNotFound();
          if (row.version !== version) throw new TenantUserConflict();
          const changed = await getVerifiedRepository(
            manager,
            TenantMembershipEntity,
          )
            .createQueryBuilder()
            .update()
            .set({
              displayName,
              status,
              version: () => '"version" + 1',
              updatedAt: ctx.eventTime,
              updatedBy: ctx.actor,
            })
            .where("tenant_id = :tenant AND id = :id AND version = :version", {
              tenant: ctx.tenant,
              id,
              version,
            })
            .returning(["id", "displayName", "status", "version"])
            .execute();
          if (changed.affected !== 1) throw new TenantUserConflict();
          const result = changed.raw[0];
          return {
            id: result.id as string,
            displayName: result.display_name as string,
            status: result.status as string,
            version: result.version as string,
          };
        },
      );
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes("tenant requires an active administrator")
      )
        throw new TenantUserConflict();
      throw error;
    }
  }
}
