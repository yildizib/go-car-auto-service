import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { PERMISSION_KEYS, type PermissionKey, type SessionView } from '@ge/contracts';
import {
  location,
  membershipLocation,
  membershipRole,
  rolePermission,
  tenant,
  tenantMembership,
  tenantRole,
} from '../../db/schema/index.js';
import { TxRunner, type Tx } from '../../db/tx/tx-runner.js';
import type { UserRow } from '../sessions/session.repository.js';

type Membership = SessionView['memberships'][number];
type LocationRef = SessionView['locations'][number];

export interface Selection {
  memberships: Membership[];
  /** The selected membership, or null while the user still has to choose a tenant. */
  membershipId: string | null;
  tenantId: string | null;
  locations: LocationRef[];
  locationId: string | null;
}

export interface Preferred {
  membershipId?: string | null;
  locationId?: string | null;
}

const KNOWN_KEYS: readonly string[] = PERMISSION_KEYS;

/** Works out what a signed-in user may act as, and renders it as the `SessionView`. */
@Injectable()
export class SessionViewService {
  constructor(private readonly txRunner: TxRunner) {}

  /**
   * Reads the user's active memberships (a user-scoped transaction, so only their own rows are
   * visible) and picks the selection: the preferred one when still valid, otherwise the only
   * choice if there is exactly one.
   */
  async resolve(tx: Tx, userId: string, preferred: Preferred = {}): Promise<Selection> {
    const memberships = await tx
      .select({
        membershipId: tenantMembership.id,
        tenantId: tenantMembership.tenantId,
        tenantName: tenant.name,
        displayName: tenantMembership.displayName,
      })
      .from(tenantMembership)
      .innerJoin(tenant, eq(tenant.id, tenantMembership.tenantId))
      .where(
        and(
          eq(tenantMembership.userId, userId),
          eq(tenantMembership.status, 'active'),
          eq(tenant.status, 'active'),
        ),
      )
      .orderBy(tenant.name);

    const chosen =
      memberships.find((m) => m.membershipId === preferred.membershipId) ??
      (memberships.length === 1 ? memberships[0] : undefined);
    if (!chosen) {
      return { memberships, membershipId: null, tenantId: null, locations: [], locationId: null };
    }

    const locations = await tx
      .select({ id: location.id, name: location.name, timeZone: location.timeZone })
      .from(membershipLocation)
      .innerJoin(
        location,
        and(
          eq(location.tenantId, membershipLocation.tenantId),
          eq(location.id, membershipLocation.locationId),
        ),
      )
      .where(
        and(
          eq(membershipLocation.membershipId, chosen.membershipId),
          eq(location.status, 'active'),
        ),
      )
      .orderBy(location.name);

    const locationId =
      locations.find((l) => l.id === preferred.locationId)?.id ??
      (locations.length === 1 ? locations[0]!.id : null);

    return {
      memberships,
      membershipId: chosen.membershipId,
      tenantId: chosen.tenantId,
      locations,
      locationId,
    };
  }

  /** Whether a location is assigned to the membership and, if so, still active. */
  async locationState(
    tx: Tx,
    membershipId: string,
    locationId: string,
  ): Promise<'active' | 'inactive' | 'unassigned'> {
    const [row] = await tx
      .select({ status: location.status })
      .from(membershipLocation)
      .innerJoin(
        location,
        and(
          eq(location.tenantId, membershipLocation.tenantId),
          eq(location.id, membershipLocation.locationId),
        ),
      )
      .where(
        and(
          eq(membershipLocation.membershipId, membershipId),
          eq(membershipLocation.locationId, locationId),
        ),
      );
    return row ? row.status : 'unassigned';
  }

  /** Permissions come from the database on every call, never from the token. */
  async permissions(tx: Tx, membershipId: string): Promise<PermissionKey[]> {
    const rows = await tx
      .selectDistinct({ key: rolePermission.permissionKey })
      .from(membershipRole)
      .innerJoin(
        tenantRole,
        and(
          eq(tenantRole.tenantId, membershipRole.tenantId),
          eq(tenantRole.id, membershipRole.roleId),
        ),
      )
      .innerJoin(
        rolePermission,
        and(
          eq(rolePermission.tenantId, tenantRole.tenantId),
          eq(rolePermission.roleId, tenantRole.id),
        ),
      )
      .where(and(eq(membershipRole.membershipId, membershipId), eq(tenantRole.status, 'active')));
    return rows
      .map((r) => r.key)
      .filter((key): key is PermissionKey => KNOWN_KEYS.includes(key))
      .sort();
  }

  async view(requestId: string, user: UserRow, selection: Selection): Promise<SessionView> {
    const permissions =
      selection.tenantId && selection.membershipId
        ? await this.txRunner.tenant(
            { tenantId: selection.tenantId, userId: user.id, requestId },
            (tx) => this.permissions(tx, selection.membershipId!),
          )
        : [];
    return {
      user: { id: user.id, loginName: user.loginName },
      passwordChangeRequired: user.mustChangePassword,
      memberships: selection.memberships,
      tenantId: selection.tenantId,
      activeLocation: selection.locations.find((l) => l.id === selection.locationId) ?? null,
      locations: selection.locations,
      permissions,
    };
  }
}
