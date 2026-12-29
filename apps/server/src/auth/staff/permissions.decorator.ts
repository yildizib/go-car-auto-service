import { SetMetadata } from '@nestjs/common';
import type { PermissionKey } from '@ge/contracts';

export const PERMISSIONS_KEY = 'ge:permissions';
export const REQUIRE_LOCATION_KEY = 'ge:require-location';
export const ALLOW_PENDING_PASSWORD_KEY = 'ge:allow-pending-password';
export const ALLOW_WITHOUT_TENANT_KEY = 'ge:allow-without-tenant';
export const PUBLIC_KEY = 'ge:public';
export const PLATFORM_ROUTE_KEY = 'ge:platform-route';

/** The caller needs every listed permission, read from the database on each request. */
export const RequirePermissions = (...keys: PermissionKey[]) => SetMetadata(PERMISSIONS_KEY, keys);

/** Location-scoped writes: the token must carry a location that is still assigned and active. */
export const RequireActiveLocation = () => SetMetadata(REQUIRE_LOCATION_KEY, true);

/** Reachable while the user still has to change a temporary password. */
export const AllowPendingPassword = () => SetMetadata(ALLOW_PENDING_PASSWORD_KEY, true);

/** Reachable before a tenant is chosen; the guard then skips the tenant checks and transaction. */
export const AllowWithoutTenant = () => SetMetadata(ALLOW_WITHOUT_TENANT_KEY, true);

/** No bearer token needed (health, login, refresh, logout). */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/** Authenticated by the platform guard instead of the staff guard. */
export const PlatformRoute = () => SetMetadata(PLATFORM_ROUTE_KEY, true);
