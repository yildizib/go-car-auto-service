import { ActorEntity } from "./actor.entity";
import { AppointmentEntity } from "./appointment.entity";
import { AppUserEntity } from "./app-user.entity";
import { AuthSessionEntity } from "./auth-session.entity";
import { CustomerContactEntity } from "./customer-contact.entity";
import { CustomerEntity } from "./customer.entity";
import { LocationEntity } from "./location.entity";
import { MembershipLocationEntity } from "./membership-location.entity";
import { MembershipRoleEntity } from "./membership-role.entity";
import { PlatformAdminEntity } from "./platform-admin.entity";
import { PlatformAuthRateLimitEntity } from "./platform-auth-rate-limit.entity";
import { PlatformMfaChallengeEntity } from "./platform-mfa-challenge.entity";
import { PlatformSessionEntity } from "./platform-session.entity";
import { RolePermissionEntity } from "./role-permission.entity";
import { ServiceVisitEntity } from "./service-visit.entity";
import { TenantMembershipEntity } from "./tenant-membership.entity";
import { TenantRoleEntity } from "./tenant-role.entity";
import { VehicleCustomerEntity } from "./vehicle-customer.entity";
import { VehicleEntity } from "./vehicle.entity";
import { VisitHandoverEntity } from "./visit-handover.entity";
import { PlatformAuthActorEntity } from "../platform-auth/orm-platform-scope";
import {
  AuditEventEntity,
  ChecklistTemplateEntity,
  IntakeCaptureEntity,
  MediaAssetEntity,
  OperationChecklistItemEntity,
  OperationPartEntity,
  ServiceOperationEntity,
  TemplateItemEntity,
  TemplateRevisionEntity,
  VisitMediaEntity,
} from "./work-media.entity";

const tenantEntities = [
  LocationEntity,
  TenantMembershipEntity,
  MembershipLocationEntity,
  TenantRoleEntity,
  MembershipRoleEntity,
  RolePermissionEntity,
  CustomerEntity,
  CustomerContactEntity,
  VehicleEntity,
  VehicleCustomerEntity,
  AppointmentEntity,
  ServiceVisitEntity,
  VisitHandoverEntity,
  ChecklistTemplateEntity,
  TemplateRevisionEntity,
  TemplateItemEntity,
  ServiceOperationEntity,
  OperationChecklistItemEntity,
  OperationPartEntity,
  MediaAssetEntity,
  VisitMediaEntity,
  IntakeCaptureEntity,
  AuditEventEntity,
];

export const runtimeEntities = {
  tenant: tenantEntities,
  staff: [ActorEntity, AppUserEntity, AuthSessionEntity],
  platform: [
    PlatformAuthActorEntity,
    PlatformAdminEntity,
    PlatformSessionEntity,
    PlatformMfaChallengeEntity,
    PlatformAuthRateLimitEntity,
  ],
  support: [],
  supportLifecycle: [],
  directory: [],
  worker: [],
} as const;
