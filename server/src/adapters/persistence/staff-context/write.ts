import { EntityManager } from "typeorm";
import { StaffContextService } from "../../../application/staff-context/service";
import { tokenHash } from "../../../domain/staff-auth/password";
import { ScopedDataSource } from "../orm/runtime-sources";
import {
  assertStaffSession,
  withOrmTenantTransaction,
} from "../orm/tenant-scope";

// Future handlers must additionally check their permission key and domain rules.
export async function withStaffContextWrite<T>(
  service: StaffContextService,
  source: ScopedDataSource<"tenant">,
  token: string,
  tenantId: string,
  locationId: string,
  requestId: string,
  action: string,
  work: (
    manager: EntityManager,
    verifySession: () => Promise<void>,
  ) => Promise<T>,
  reason?: string,
): Promise<T> {
  const selection = await service.resolve(token, tenantId, locationId);
  const hash = tokenHash(token)!;
  return withOrmTenantTransaction(
    source,
    {
      tenantId: selection.tenantId,
      actorId: selection.actorId,
      requestId,
      write: { action, locationId: selection.locationId, reason },
    },
    async (manager) => {
      const verifySession = () => assertStaffSession(manager, hash);
      await verifySession();
      return work(manager, verifySession);
    },
  );
}
