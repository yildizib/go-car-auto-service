import { EntityManager } from "typeorm";
import {
  StaffContextService,
  StaffContextUnavailable,
} from "../../../application/staff-context/service";
import { tokenHash } from "../../../domain/staff-auth/password";
import { ScopedDataSource } from "../orm/runtime-sources";
import {
  staffReadAllowed,
  withOrmTenantTransaction,
} from "../orm/tenant-scope";

export async function withStaffContextRead<T>(
  service: StaffContextService,
  source: ScopedDataSource<"tenant">,
  token: string,
  tenantId: string,
  locationId: string,
  requestId: string,
  work: (manager: EntityManager) => Promise<T>,
): Promise<T> {
  const selection = await service.resolve(token, tenantId, locationId);
  const hash = tokenHash(token)!;
  return withOrmTenantTransaction(
    source,
    { tenantId: selection.tenantId, actorId: selection.actorId, requestId },
    async (manager) => {
      if (!(await staffReadAllowed(manager, hash, selection.locationId)))
        throw new StaffContextUnavailable();
      return work(manager);
    },
  );
}
