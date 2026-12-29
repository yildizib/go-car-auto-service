import { PERMISSION_GROUPS, PERMISSION_KEYS, type PermissionKey } from '@ge/contracts';

export { PERMISSION_KEYS, type PermissionKey };

export interface DefaultRole {
  name: 'Reception' | 'Technician' | 'Chief' | 'Tenant Admin';
  protectedAdmin: boolean;
  permissions: readonly PermissionKey[];
}

const OPERATIONAL: readonly PermissionKey[] = [
  ...PERMISSION_GROUPS.appointment,
  ...PERMISSION_GROUPS.customer,
  'vehicle.read',
  'vehicle.create',
  'vehicle.update_open',
  'visit.read',
  'visit.create',
  'visit.update_open',
  ...PERMISSION_GROUPS.work,
];

/** Roles created for every new tenant (docs/PLAN.md, docs/ERD.md §A). */
export const DEFAULT_ROLES: readonly DefaultRole[] = [
  { name: 'Reception', protectedAdmin: false, permissions: OPERATIONAL },
  { name: 'Technician', protectedAdmin: false, permissions: OPERATIONAL },
  {
    name: 'Chief',
    protectedAdmin: false,
    permissions: [...OPERATIONAL, 'visit.close', 'visit.cancel'],
  },
  { name: 'Tenant Admin', protectedAdmin: true, permissions: PERMISSION_KEYS },
];
