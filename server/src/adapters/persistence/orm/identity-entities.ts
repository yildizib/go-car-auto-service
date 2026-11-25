import { ActorEntity } from "./actor.entity";
import { TenantEntity } from "./tenant.entity";
import { AppUserEntity } from "./app-user.entity";
import { PlatformAdminEntity } from "./platform-admin.entity";
import { LocationEntity } from "./location.entity";
import { AuthSessionEntity } from "./auth-session.entity";
import { TenantMembershipEntity } from "./tenant-membership.entity";
import { TenantRoleEntity } from "./tenant-role.entity";
import { MembershipLocationEntity } from "./membership-location.entity";
import { MembershipRoleEntity } from "./membership-role.entity";
import { PermissionDefinitionEntity } from "./permission-definition.entity";
import { RolePermissionEntity } from "./role-permission.entity";
import { PlatformSessionEntity } from "./platform-session.entity";
import { SupportSessionEntity } from "./support-session.entity";
import { PlatformAuthRateLimitEntity } from "./platform-auth-rate-limit.entity";
import { PlatformMfaChallengeEntity } from "./platform-mfa-challenge.entity";

// Registration is owned by the integrating schema-mapping change.
export const identityEntities = [
  ActorEntity,
  TenantEntity,
  AppUserEntity,
  PlatformAdminEntity,
  LocationEntity,
  AuthSessionEntity,
  TenantMembershipEntity,
  TenantRoleEntity,
  MembershipLocationEntity,
  MembershipRoleEntity,
  PermissionDefinitionEntity,
  RolePermissionEntity,
  PlatformSessionEntity,
  SupportSessionEntity,
  PlatformAuthRateLimitEntity,
  PlatformMfaChallengeEntity,
];
