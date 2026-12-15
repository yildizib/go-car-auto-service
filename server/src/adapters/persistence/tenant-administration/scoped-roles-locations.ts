import { EntityManager, IsNull } from "typeorm";
import { StaffContextService } from "../../../application/staff-context/service";
import {
  TenantAdministrationConflict as AdministrationConflict,
  TenantAdministrationForbidden as AdministrationForbidden,
  TenantAdministrationNotFound as AdministrationNotFound,
} from "../../../application/tenant-administration/service";
import {
  PERMISSION_KEYS,
  PermissionKey,
} from "../../../domain/permissions/catalog";
import {
  AdministrationSelection,
  TenantAdministrationPort,
  TenantLocation,
  TenantRole,
  TenantSettings,
  TrashedTenantRole,
} from "../../../ports/tenant-administration";
import { LocationEntity } from "../orm/location.entity";
import { MembershipRoleEntity } from "../orm/membership-role.entity";
import { RolePermissionEntity } from "../orm/role-permission.entity";
import { ScopedDataSource } from "../orm/runtime-sources";
import { TenantRoleEntity } from "../orm/tenant-role.entity";
import {
  getVerifiedRepository,
  readTenantSettings,
  TenantSettingsRow,
  updateTenantSettings,
} from "../orm/tenant-scope";
import {
  hasOrmPermission,
  lockOrmTenantAdministration,
  ormPermissionWriteContext,
  setOrmGrant,
} from "../permissions/orm-permission-repository";
import { withStaffContextRead } from "../staff-context/read";
import { withStaffContextWrite } from "../staff-context/write";

function role(row: TenantRoleEntity): TenantRole {
  return {
    id: row.id,
    name: row.name,
    status: row.status as "active" | "inactive",
    protectedAdmin: row.protectedAdmin,
    version: row.version,
  };
}

function location(row: LocationEntity): TenantLocation {
  return {
    id: row.id,
    name: row.name,
    status: row.status as "active" | "inactive",
    version: row.version,
  };
}

function settings(row: TenantSettingsRow): TenantSettings {
  if (!["tr", "en", "es"].includes(row.default_locale))
    throw new Error("Unsupported tenant locale");
  return {
    id: row.id,
    name: row.name,
    defaultLocale: row.default_locale as "tr" | "en" | "es",
    status: row.status,
    version: row.version,
  };
}

export class ScopedRolesLocations implements TenantAdministrationPort {
  constructor(
    private readonly context: StaffContextService,
    private readonly source: ScopedDataSource<"tenant">,
  ) {}

  permissionCatalog(s: AdministrationSelection): Promise<PermissionKey[]> {
    return this.read(s, "role.manage", async () => [...PERMISSION_KEYS]);
  }

  effectivePermissions(s: AdministrationSelection): Promise<PermissionKey[]> {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenantId,
      s.locationId,
      s.requestId,
      async (manager) => {
        const allowed: PermissionKey[] = [];
        for (const key of PERMISSION_KEYS) {
          if (await hasOrmPermission(manager, key)) allowed.push(key);
        }
        return allowed;
      },
    );
  }

  settings(s: AdministrationSelection): Promise<TenantSettings> {
    return this.read(s, "tenant.settings", async (manager) => {
      const found = await readTenantSettings(manager);
      if (!found) throw new AdministrationNotFound();
      return settings(found);
    });
  }

  updateSettings(
    s: AdministrationSelection,
    version: string,
    name: string,
    locale: "tr" | "en" | "es",
  ): Promise<TenantSettings> {
    return this.write(
      s,
      "tenant.settings",
      "tenant.settings.update",
      async (manager) => {
        const found = await updateTenantSettings(
          manager,
          version,
          name,
          locale,
        );
        if (!found) throw new AdministrationConflict();
        return settings(found);
      },
    );
  }

  private read<T>(
    s: AdministrationSelection,
    permission: PermissionKey,
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenantId,
      s.locationId,
      s.requestId,
      async (manager) => {
        if (!(await hasOrmPermission(manager, permission)))
          throw new AdministrationForbidden();
        return work(manager);
      },
    );
  }

  private async write<T>(
    s: AdministrationSelection,
    permission: PermissionKey,
    action: string,
    work: (
      manager: EntityManager,
      verifySession: () => Promise<void>,
    ) => Promise<T>,
  ): Promise<T> {
    try {
      return await withStaffContextWrite(
        this.context,
        this.source,
        s.token,
        s.tenantId,
        s.locationId,
        s.requestId,
        action,
        async (manager, verifySession) => {
          const ctx = await ormPermissionWriteContext(manager);
          await lockOrmTenantAdministration(manager, ctx.tenant);
          if (!(await hasOrmPermission(manager, permission)))
            throw new AdministrationForbidden();
          return work(manager, verifySession);
        },
      );
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error.code === "23505" ||
          error.code === "40001" ||
          error.code === "40P01")
      )
        throw new AdministrationConflict();
      throw error;
    }
  }

  private async findRole(
    manager: EntityManager,
    tenant: string,
    id: string,
    lock = false,
  ): Promise<TenantRoleEntity> {
    const query = getVerifiedRepository(manager, TenantRoleEntity)
      .createQueryBuilder("r")
      .where("r.tenantId = :tenant AND r.id = :id AND r.deletedAt IS NULL", {
        tenant,
        id,
      });
    if (lock) query.setLock("pessimistic_write");
    const row = await query.getOne();
    if (!row) throw new AdministrationNotFound();
    return row;
  }

  private async findLocation(
    manager: EntityManager,
    tenant: string,
    id: string,
    lock = false,
  ): Promise<LocationEntity> {
    const query = getVerifiedRepository(manager, LocationEntity)
      .createQueryBuilder("l")
      .where("l.tenantId = :tenant AND l.id = :id", { tenant, id });
    if (lock) query.setLock("pessimistic_write");
    const row = await query.getOne();
    if (!row) throw new AdministrationNotFound();
    return row;
  }

  roles(s: AdministrationSelection) {
    return this.read(s, "role.manage", async (manager) => {
      const rows = await getVerifiedRepository(manager, TenantRoleEntity)
        .createQueryBuilder("r")
        .where("r.tenantId = :tenant AND r.deletedAt IS NULL", {
          tenant: s.tenantId,
        })
        .orderBy("r.id", "ASC")
        .getMany();
      return rows.map(role);
    });
  }

  role(s: AdministrationSelection, id: string) {
    return this.read(s, "role.manage", async (manager) =>
      role(await this.findRole(manager, s.tenantId, id)),
    );
  }
  private async requireTrashPermission(
    manager: EntityManager,
    permission: "trash.read" | "trash.restore",
  ) {
    if (!(await hasOrmPermission(manager, permission)))
      throw new AdministrationForbidden();
  }
  private deletedRoleProjection(manager: EntityManager, tenant: string) {
    return getVerifiedRepository(manager, TenantRoleEntity)
      .createQueryBuilder("r")
      .select("r.id", "id")
      .addSelect("r.name", "name")
      .addSelect("r.status", "status")
      .addSelect("r.version", "version")
      .addSelect("r.protectedAdmin", "protectedAdmin")
      .addSelect(
        `to_char(r.deletedAt AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        "deletedAt",
      )
      .addSelect("r.deletedBy", "deletedBy")
      .where(
        "r.tenantId = :tenant AND r.deletedAt IS NOT NULL AND r.protectedAdmin = false",
        { tenant },
      );
  }
  deletedRoles(s: AdministrationSelection, limit: number, offset: number) {
    return this.read(s, "role.manage", async (manager) => {
      await this.requireTrashPermission(manager, "trash.read");
      return this.deletedRoleProjection(manager, s.tenantId)
        .orderBy("r.deletedAt", "DESC")
        .addOrderBy("r.id", "DESC")
        .limit(limit)
        .offset(offset)
        .getRawMany<TrashedTenantRole>();
    });
  }
  deletedRole(s: AdministrationSelection, id: string) {
    return this.read(s, "role.manage", async (manager) => {
      await this.requireTrashPermission(manager, "trash.read");
      const row = await this.deletedRoleProjection(manager, s.tenantId)
        .andWhere("r.id = :id", { id })
        .getRawOne<TrashedTenantRole>();
      if (!row) throw new AdministrationNotFound();
      return row;
    });
  }
  deleteRole(s: AdministrationSelection, id: string, version: string) {
    return this.changeRoleDeletion(s, id, version, true);
  }
  restoreRole(s: AdministrationSelection, id: string, version: string) {
    return this.changeRoleDeletion(s, id, version, false);
  }
  private changeRoleDeletion(
    s: AdministrationSelection,
    id: string,
    version: string,
    deleted: boolean,
  ) {
    return this.write(
      s,
      "role.manage",
      deleted ? "role.delete" : "role.restore",
      async (manager, verifySession) => {
        if (!deleted) {
          await this.requireTrashPermission(manager, "trash.read");
          await this.requireTrashPermission(manager, "trash.restore");
        }
        const repository = getVerifiedRepository(manager, TenantRoleEntity);
        const current = await repository.findOne({
          where: { tenantId: s.tenantId, id },
          lock: { mode: "pessimistic_write" },
        });
        if (!current) throw new AdministrationNotFound();
        // The protected role carries the last-admin invariant; membership grants are separate records.
        if (
          current.protectedAdmin ||
          current.version !== version ||
          Boolean(current.deletedAt) === deleted
        )
          throw new AdministrationConflict();
        if (
          await getVerifiedRepository(manager, MembershipRoleEntity).existsBy({
            tenantId: s.tenantId,
            roleId: id,
            deletedAt: IsNull(),
          })
        )
          throw new AdministrationConflict();
        const ctx = await ormPermissionWriteContext(manager);
        await verifySession();
        const nextVersion = (BigInt(current.version) + 1n).toString();
        await repository.update(
          { tenantId: ctx.tenant, id },
          {
            deletedAt: deleted ? ctx.eventTime : null,
            deletedBy: deleted ? ctx.actor : null,
            updatedAt: ctx.eventTime,
            updatedBy: ctx.actor,
            version: nextVersion,
          },
        );
        return { id, version: nextVersion };
      },
    );
  }

  rolePermissions(s: AdministrationSelection, id: string) {
    return this.read(s, "role.manage", async (manager) => {
      await this.findRole(manager, s.tenantId, id);
      const grants = await getVerifiedRepository(manager, RolePermissionEntity)
        .createQueryBuilder("g")
        .where(
          "g.tenantId = :tenant AND g.roleId = :id AND g.deletedAt IS NULL",
          { tenant: s.tenantId, id },
        )
        .orderBy("g.permissionKey", "ASC")
        .getMany();
      return grants.map((grant) => grant.permissionKey as PermissionKey);
    });
  }

  createRole(s: AdministrationSelection, name: string) {
    return this.write(s, "role.manage", "role.create", async (manager) => {
      const ctx = await ormPermissionWriteContext(manager);
      const inserted = await getVerifiedRepository(manager, TenantRoleEntity)
        .createQueryBuilder()
        .insert()
        .values({
          tenantId: ctx.tenant,
          name,
          status: "active",
          protectedAdmin: false,
          createdAt: ctx.eventTime,
          createdBy: ctx.actor,
        })
        .returning(["id"])
        .execute();
      return role(
        await this.findRole(manager, ctx.tenant, inserted.raw[0].id as string),
      );
    });
  }

  updateRole(
    s: AdministrationSelection,
    id: string,
    version: string,
    name: string,
    status: "active" | "inactive",
  ) {
    return this.write(s, "role.manage", "role.update", async (manager) => {
      const ctx = await ormPermissionWriteContext(manager);
      const current = await this.findRole(manager, ctx.tenant, id, true);
      if (current.version !== version || current.protectedAdmin)
        throw new AdministrationConflict();
      const result = await getVerifiedRepository(manager, TenantRoleEntity)
        .createQueryBuilder()
        .update()
        .set({
          name,
          status,
          updatedAt: ctx.eventTime,
          updatedBy: ctx.actor,
          version: () => '"version" + 1',
        })
        .where("tenant_id = :tenant AND id = :id AND version = :version", {
          tenant: ctx.tenant,
          id,
          version,
        })
        .execute();
      if (result.affected !== 1) throw new AdministrationConflict();
      return role(await this.findRole(manager, ctx.tenant, id));
    });
  }

  setRolePermission(
    s: AdministrationSelection,
    id: string,
    version: string,
    key: PermissionKey,
    granted: boolean,
  ) {
    return this.write(
      s,
      "role.manage",
      "role.permission.update",
      async (manager) => {
        const ctx = await ormPermissionWriteContext(manager);
        const current = await this.findRole(manager, ctx.tenant, id, true);
        if (current.version !== version || current.protectedAdmin)
          throw new AdministrationConflict();
        if (!granted) {
          const existing = await getVerifiedRepository(
            manager,
            RolePermissionEntity,
          )
            .createQueryBuilder("g")
            .where(
              "g.tenantId = :tenant AND g.roleId = :id AND g.permissionKey = :key AND g.deletedAt IS NULL",
              { tenant: ctx.tenant, id, key },
            )
            .getOne();
          if (!existing) throw new AdministrationNotFound();
        }
        await setOrmGrant(manager, "rolePermission", id, key, granted);
        const result = await getVerifiedRepository(manager, TenantRoleEntity)
          .createQueryBuilder()
          .update()
          .set({
            updatedAt: ctx.eventTime,
            updatedBy: ctx.actor,
            version: () => '"version" + 1',
          })
          .where("tenant_id = :tenant AND id = :id AND version = :version", {
            tenant: ctx.tenant,
            id,
            version,
          })
          .execute();
        if (result.affected !== 1) throw new AdministrationConflict();
      },
    );
  }

  locations(s: AdministrationSelection) {
    return this.read(s, "location.manage", async (manager) => {
      const rows = await getVerifiedRepository(manager, LocationEntity)
        .createQueryBuilder("l")
        .where("l.tenantId = :tenant", { tenant: s.tenantId })
        .orderBy("l.id", "ASC")
        .getMany();
      return rows.map(location);
    });
  }

  location(s: AdministrationSelection, id: string) {
    return this.read(s, "location.manage", async (manager) =>
      location(await this.findLocation(manager, s.tenantId, id)),
    );
  }

  createLocation(s: AdministrationSelection, name: string) {
    return this.write(
      s,
      "location.manage",
      "location.create",
      async (manager) => {
        const ctx = await ormPermissionWriteContext(manager);
        const inserted = await getVerifiedRepository(manager, LocationEntity)
          .createQueryBuilder()
          .insert()
          .values({
            tenantId: ctx.tenant,
            name,
            status: "active",
            createdAt: ctx.eventTime,
            createdBy: ctx.actor,
          })
          .returning(["id"])
          .execute();
        return location(
          await this.findLocation(
            manager,
            ctx.tenant,
            inserted.raw[0].id as string,
          ),
        );
      },
    );
  }

  updateLocation(
    s: AdministrationSelection,
    id: string,
    version: string,
    name: string,
    status: "active" | "inactive",
  ) {
    return this.write(
      s,
      "location.manage",
      "location.update",
      async (manager) => {
        const ctx = await ormPermissionWriteContext(manager);
        const current = await this.findLocation(manager, ctx.tenant, id, true);
        if (current.version !== version) throw new AdministrationConflict();
        const result = await getVerifiedRepository(manager, LocationEntity)
          .createQueryBuilder()
          .update()
          .set({
            name,
            status,
            updatedAt: ctx.eventTime,
            updatedBy: ctx.actor,
            version: () => '"version" + 1',
          })
          .where("tenant_id = :tenant AND id = :id AND version = :version", {
            tenant: ctx.tenant,
            id,
            version,
          })
          .execute();
        if (result.affected !== 1) throw new AdministrationConflict();
        return location(await this.findLocation(manager, ctx.tenant, id));
      },
    );
  }
}
