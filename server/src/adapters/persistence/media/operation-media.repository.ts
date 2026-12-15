import { EntityManager, IsNull } from "typeorm";
import { getVerifiedRepository } from "../orm/tenant-scope";
import {
  MediaAssetEntity,
  ServiceOperationEntity,
  VisitMediaEntity,
} from "../orm/work-media.entity";

export function activeMediaOperation(
  manager: EntityManager,
  tenantId: string,
  visitId: string,
  operationId: string,
) {
  return getVerifiedRepository(manager, ServiceOperationEntity).findOneBy({
    tenantId,
    visitId,
    id: operationId,
    deletedAt: IsNull(),
  });
}

export function hasOperationImage(
  manager: EntityManager,
  tenantId: string,
  visitId: string,
  operationId: string,
  excludingLink?: string,
) {
  const query = getVerifiedRepository(manager, VisitMediaEntity)
    .createQueryBuilder("link")
    .innerJoin(
      MediaAssetEntity,
      "asset",
      "asset.tenantId = link.tenantId AND asset.id = link.assetId",
    )
    .where(
      "link.tenantId = :tenantId AND link.visitId = :visitId AND link.operationId = :operationId",
      {
        tenantId,
        visitId,
        operationId,
      },
    )
    .andWhere("link.deletedAt IS NULL AND asset.status = :status", {
      status: "active",
    })
    .andWhere("asset.mimeType IN (:...types)", {
      types: ["image/jpeg", "image/png"],
    });
  if (excludingLink)
    query.andWhere("link.id <> :excludingLink", { excludingLink });
  return query.getExists();
}
