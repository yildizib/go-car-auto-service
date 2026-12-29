import { z } from 'zod';

/** The fixed V1 permission catalog (docs/ERD.md §A), grouped for display. */
export const PERMISSION_GROUPS = {
  appointment: [
    'appointment.read',
    'appointment.create',
    'appointment.update',
    'appointment.cancel',
  ],
  customer: ['customer.read', 'customer.create', 'customer.update'],
  vehicle: ['vehicle.read', 'vehicle.create', 'vehicle.update_open', 'vehicle.amend_delivered'],
  visit: [
    'visit.read',
    'visit.create',
    'visit.update_open',
    'visit.close',
    'visit.cancel',
    'visit.amend_closed',
  ],
  work: [
    'checklist.apply',
    'checklist.update',
    'operation.create',
    'operation.update_open',
    'operation.void_open',
    'media.add',
    'media.void_open',
    'history.read',
  ],
  administration: [
    'template.manage',
    'user.manage',
    'role.manage',
    'location.manage',
    'tenant.settings',
    'audit.read',
  ],
} as const;

export type PermissionGroup = keyof typeof PERMISSION_GROUPS;
export type PermissionKey = (typeof PERMISSION_GROUPS)[PermissionGroup][number];

export const PERMISSION_KEYS: readonly PermissionKey[] = Object.values(PERMISSION_GROUPS).flat();

export const permissionKeySchema = z.enum(PERMISSION_KEYS as [PermissionKey, ...PermissionKey[]]);
