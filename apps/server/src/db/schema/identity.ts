import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => timestamptz('created_at').notNull().defaultNow();
const updatedAt = () => timestamptz('updated_at').notNull().defaultNow();
const version = () => bigint('version', { mode: 'number' }).notNull().default(1);

export const entityStatus = pgEnum('entity_status', ['active', 'inactive']);
export const tenantStatus = pgEnum('tenant_status', ['active', 'inactive', 'suspended']);
export const sessionAudience = pgEnum('session_audience', ['staff', 'platform']);

// ---- Global tables (no tenant_id; not row-level secured) -------------------------------

export const tenant = pgTable('tenant', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  status: tenantStatus('status').notNull().default('active'),
  defaultLocale: text('default_locale').notNull().default('tr'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  version: version(),
});

export const appUser = pgTable(
  'app_user',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    loginName: text('login_name').notNull(),
    passwordHash: text('password_hash').notNull(),
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    tempPasswordExpiresAt: timestamptz('temp_password_expires_at'),
    failedLoginCount: integer('failed_login_count').notNull().default(0),
    status: entityStatus('status').notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [uniqueIndex('app_user_login_name_lower_uq').on(sql`lower(${t.loginName})`)],
);

export const platformAdmin = pgTable('platform_admin', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => appUser.id),
  status: entityStatus('status').notNull().default('active'),
  totpSecretEnc: bytea('totp_secret_enc').notNull(),
  totpLastStep: bigint('totp_last_step', { mode: 'number' }).notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Global on purpose: it is read before a tenant is known (login, refresh). The selected tenant,
 * membership and location are therefore NOT named tenant_id, which would make the RLS guard
 * demand row-level security here. Authorization never trusts these columns without re-checking
 * the membership inside a tenant transaction.
 */
export const authSession = pgTable(
  'auth_session',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id),
    audience: sessionAudience('audience').notNull(),
    familyId: uuid('family_id').notNull(),
    activeTenantId: uuid('active_tenant_id').references(() => tenant.id),
    membershipId: uuid('membership_id'),
    activeLocationId: uuid('active_location_id'),
    refreshTokenHash: text('refresh_token_hash').notNull().unique(),
    expiresAt: timestamptz('expires_at').notNull(),
    revokedAt: timestamptz('revoked_at'),
    replacedAt: timestamptz('replaced_at'),
    lastUsedAt: timestamptz('last_used_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('auth_session_user_idx').on(t.userId),
    index('auth_session_family_idx').on(t.familyId),
  ],
);

export const permissionDefinition = pgTable('permission_definition', {
  permissionKey: text('permission_key').primaryKey(),
  description: text('description').notNull(),
});

// ---- Tenant tables (tenant_id, composite FKs, forced RLS in 0002_identity_rls) ---------

export const location = pgTable(
  'location',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenant.id),
    name: text('name').notNull(),
    timeZone: text('time_zone').notNull(),
    status: entityStatus('status').notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [unique('location_tenant_id_uq').on(t.tenantId, t.id)],
);

export const tenantMembership = pgTable(
  'tenant_membership',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenant.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id),
    displayName: text('display_name').notNull(),
    status: entityStatus('status').notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    unique('tenant_membership_tenant_id_uq').on(t.tenantId, t.id),
    unique('tenant_membership_tenant_user_uq').on(t.tenantId, t.userId),
    index('tenant_membership_user_idx').on(t.userId),
  ],
);

export const tenantRole = pgTable(
  'tenant_role',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenant.id),
    name: text('name').notNull(),
    protectedAdmin: boolean('protected_admin').notNull().default(false),
    status: entityStatus('status').notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    unique('tenant_role_tenant_id_uq').on(t.tenantId, t.id),
    uniqueIndex('tenant_role_name_lower_uq').on(t.tenantId, sql`lower(${t.name})`),
    uniqueIndex('tenant_role_one_protected_admin_uq')
      .on(t.tenantId)
      .where(sql`${t.protectedAdmin}`),
  ],
);

export const membershipLocation = pgTable(
  'membership_location',
  {
    tenantId: uuid('tenant_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    locationId: uuid('location_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.membershipId, t.locationId] }),
    foreignKey({
      columns: [t.tenantId, t.membershipId],
      foreignColumns: [tenantMembership.tenantId, tenantMembership.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.locationId],
      foreignColumns: [location.tenantId, location.id],
    }),
  ],
);

export const membershipRole = pgTable(
  'membership_role',
  {
    tenantId: uuid('tenant_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    roleId: uuid('role_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.membershipId, t.roleId] }),
    foreignKey({
      columns: [t.tenantId, t.membershipId],
      foreignColumns: [tenantMembership.tenantId, tenantMembership.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.roleId],
      foreignColumns: [tenantRole.tenantId, tenantRole.id],
    }),
  ],
);

export const rolePermission = pgTable(
  'role_permission',
  {
    tenantId: uuid('tenant_id').notNull(),
    roleId: uuid('role_id').notNull(),
    permissionKey: text('permission_key')
      .notNull()
      .references(() => permissionDefinition.permissionKey),
  },
  (t) => [
    primaryKey({ columns: [t.roleId, t.permissionKey] }),
    foreignKey({
      columns: [t.tenantId, t.roleId],
      foreignColumns: [tenantRole.tenantId, tenantRole.id],
    }),
  ],
);

export const supportSession = pgTable(
  'support_session',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenant.id),
    platformUserId: uuid('platform_user_id')
      .notNull()
      .references(() => platformAdmin.userId),
    reason: text('reason').notNull(),
    expiresAt: timestamptz('expires_at').notNull(),
    endedAt: timestamptz('ended_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('support_session_tenant_idx').on(t.tenantId),
    index('support_session_platform_user_idx').on(t.platformUserId, t.createdAt.desc()),
    check(
      'support_session_end_after_start',
      sql`${t.endedAt} is null or ${t.endedAt} >= ${t.createdAt}`,
    ),
  ],
);
