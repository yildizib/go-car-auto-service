import { EntityManager } from "typeorm";
import { assertVerifiedManager, getVerifiedRepository } from "./tenant-scope";
import { LocationEntity } from "./location.entity";

// Construct only inside withOrmTenantTransaction's callback.
export class LocationRepository {
  constructor(private readonly manager: EntityManager) {
    assertVerifiedManager(manager);
  }
  listActive(): Promise<LocationEntity[]> {
    assertVerifiedManager(this.manager);
    return getVerifiedRepository(this.manager, LocationEntity).find({
      where: { status: "active" },
      order: { id: "ASC" },
    });
  }
  findById(id: string): Promise<LocationEntity | null> {
    assertVerifiedManager(this.manager);
    return getVerifiedRepository(this.manager, LocationEntity).findOneBy({
      id,
    });
  }
}
