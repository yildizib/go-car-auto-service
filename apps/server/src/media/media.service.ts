import { createHash, randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  PayloadTooLargeException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { and, asc, count, eq, isNull } from 'drizzle-orm';
import {
  MEDIA_MAX_PER_VISIT,
  type VisitMediaItem,
  type VisitMediaList,
  type VoidMediaRequest,
} from '@ge/contracts';
import type { Actor } from '../auth/staff/current-actor.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import {
  mediaAsset,
  serviceOperation,
  serviceVisit,
  tenantMembership,
  visitMedia,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx/tx-runner.js';
import { HistoryWriter } from '../front-desk/history/history.writer.js';
import { conflict, notFound } from '../tenant-admin/common.js';
import { buildStorageKey } from './keys.js';
import { sniffImageType } from './sniff.js';
import { STORAGE_PORT, type StoragePort } from './storage/storage.port.js';

type VisitRow = typeof serviceVisit.$inferSelect;

export interface UploadInput {
  /** `null` when the request had no file part. */
  file: Buffer | null;
  /** The size limit cut the file short; `file` is then not usable. */
  tooLarge: boolean;
  operationId: string | null;
}

/** Photos of a visit: bytes go through the storage port, metadata and links into the database. */
@Injectable()
export class MediaService {
  constructor(
    private readonly history: HistoryWriter,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(tx: Tx, visitId: string): Promise<VisitMediaList> {
    await this.loadVisit(tx, visitId);
    const rows = await this.selectItems(tx)
      .where(and(eq(visitMedia.visitId, visitId), isNull(visitMedia.voidedAt)))
      .orderBy(asc(visitMedia.createdAt), asc(visitMedia.id));
    return { media: rows.map(toItem) };
  }

  async content(tx: Tx, linkId: string) {
    const [row] = await tx
      .select({ storageKey: mediaAsset.storageKey, mimeType: mediaAsset.mimeType })
      .from(visitMedia)
      .innerJoin(
        mediaAsset,
        and(eq(mediaAsset.tenantId, visitMedia.tenantId), eq(mediaAsset.id, visitMedia.assetId)),
      )
      .where(and(eq(visitMedia.id, linkId), isNull(visitMedia.voidedAt)));
    if (!row) throw notFound();
    const file = await this.storage.get(row.storageKey).catch(() => {
      throw notFound();
    });
    return { mimeType: row.mimeType, size: file.size, stream: file.stream };
  }

  async add(tx: Tx, actor: Actor, visitId: string, input: UploadInput): Promise<VisitMediaItem> {
    const visit = await this.loadOpenVisit(tx, actor, visitId);
    if (input.operationId) {
      const [op] = await tx
        .select({ voidedAt: serviceOperation.voidedAt })
        .from(serviceOperation)
        .where(
          and(eq(serviceOperation.id, input.operationId), eq(serviceOperation.visitId, visitId)),
        );
      if (!op || op.voidedAt) {
        throw new UnprocessableEntityException({ code: 'operation_invalid' });
      }
    }
    if (input.tooLarge) throw new PayloadTooLargeException({ code: 'file_too_large' });
    if (!input.file || input.file.length === 0) {
      throw new UnprocessableEntityException({ code: 'file_required' });
    }
    const mime = sniffImageType(input.file.subarray(0, 32));
    if (!mime) throw new UnsupportedMediaTypeException({ code: 'unsupported_media_type' });

    const [live] = await tx
      .select({ n: count() })
      .from(visitMedia)
      .where(and(eq(visitMedia.visitId, visitId), isNull(visitMedia.voidedAt)));
    if ((live?.n ?? 0) >= MEDIA_MAX_PER_VISIT) throw conflict('media_limit_reached');

    const assetId = randomUUID();
    const key = buildStorageKey(actor.tenantId, assetId, new Date());
    await this.storage.put(key, input.file, mime);
    try {
      await tx.insert(mediaAsset).values({
        id: assetId,
        tenantId: actor.tenantId,
        storageKey: key,
        mimeType: mime,
        sizeBytes: input.file.length,
        sha256: createHash('sha256').update(input.file).digest('hex'),
        uploadedByMembershipId: actor.membershipId,
      });
      const [link] = await tx
        .insert(visitMedia)
        .values({
          tenantId: actor.tenantId,
          visitId,
          operationId: input.operationId,
          assetId,
          purpose: input.operationId ? 'operation' : 'intake',
          linkedByMembershipId: actor.membershipId,
        })
        .returning({ id: visitMedia.id });
      await this.history.record(tx, actor, {
        subjectType: 'visit',
        subjectId: visitId,
        visitId,
        eventCode: 'media.added',
        eventData: { linkId: link!.id, operationId: input.operationId },
        locationId: visit.locationId,
      });
      return await this.loadItem(tx, link!.id);
    } catch (error) {
      await this.storage.remove(key).catch(() => undefined);
      throw error;
    }
  }

  async void(
    tx: Tx,
    actor: Actor,
    visitId: string,
    linkId: string,
    body: VoidMediaRequest,
  ): Promise<VisitMediaItem> {
    const visit = await this.loadOpenVisit(tx, actor, visitId);
    const [link] = await tx
      .select()
      .from(visitMedia)
      .where(and(eq(visitMedia.id, linkId), eq(visitMedia.visitId, visitId)))
      .for('update');
    if (!link) throw notFound();
    if (link.voidedAt) throw conflict('media_voided');
    await tx
      .update(visitMedia)
      .set({
        voidedAt: new Date(),
        voidedByMembershipId: actor.membershipId,
        voidReason: body.reason,
      })
      .where(eq(visitMedia.id, linkId));
    await this.history.record(tx, actor, {
      subjectType: 'visit',
      subjectId: visitId,
      visitId,
      eventCode: 'media.voided',
      eventData: { linkId, operationId: link.operationId },
      locationId: visit.locationId,
    });
    return this.loadItem(tx, linkId);
  }

  private selectItems(tx: Tx) {
    return tx
      .select({
        id: visitMedia.id,
        visitId: visitMedia.visitId,
        operationId: visitMedia.operationId,
        purpose: visitMedia.purpose,
        mimeType: mediaAsset.mimeType,
        sizeBytes: mediaAsset.sizeBytes,
        addedBy: tenantMembership.displayName,
        createdAt: visitMedia.createdAt,
        voidedAt: visitMedia.voidedAt,
      })
      .from(visitMedia)
      .innerJoin(
        mediaAsset,
        and(eq(mediaAsset.tenantId, visitMedia.tenantId), eq(mediaAsset.id, visitMedia.assetId)),
      )
      .innerJoin(
        tenantMembership,
        and(
          eq(tenantMembership.tenantId, visitMedia.tenantId),
          eq(tenantMembership.id, visitMedia.linkedByMembershipId),
        ),
      );
  }

  private async loadItem(tx: Tx, linkId: string): Promise<VisitMediaItem> {
    const [row] = await this.selectItems(tx).where(eq(visitMedia.id, linkId));
    if (!row) throw notFound();
    return toItem(row);
  }

  private async loadVisit(tx: Tx, visitId: string, lock = false): Promise<VisitRow> {
    const query = tx.select().from(serviceVisit).where(eq(serviceVisit.id, visitId));
    const [visit] = await (lock ? query.for('update') : query);
    if (!visit) throw notFound();
    return visit;
  }

  /** Locks the visit, then checks location and status so a closing visit cannot race a write. */
  private async loadOpenVisit(tx: Tx, actor: Actor, visitId: string): Promise<VisitRow> {
    const visit = await this.loadVisit(tx, visitId, true);
    if (actor.activeLocationId !== visit.locationId) {
      throw new ForbiddenException({ code: 'wrong_location' });
    }
    if (visit.status !== 'open') throw conflict('visit_not_open');
    return visit;
  }
}

function toItem(row: {
  id: string;
  visitId: string;
  operationId: string | null;
  purpose: string;
  mimeType: string;
  sizeBytes: number;
  addedBy: string;
  createdAt: Date;
  voidedAt: Date | null;
}): VisitMediaItem {
  return {
    id: row.id,
    visitId: row.visitId,
    operationId: row.operationId,
    purpose: row.purpose as VisitMediaItem['purpose'],
    mimeType: row.mimeType as VisitMediaItem['mimeType'],
    sizeBytes: row.sizeBytes,
    addedBy: row.addedBy,
    createdAt: row.createdAt.toISOString(),
    voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
  };
}
