import { ForbiddenException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import type {
  CapturesResponse,
  CaptureView,
  CreateCapturesRequest,
  IntakeField,
} from '@ge/contracts';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Actor } from '../../auth/staff/index.js';
import { normalizePlate, normalizeVin } from '../../common/normalize.js';
import { intakeCapture, serviceVisit, vehicle, visitMedia } from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';
import { conflict, notFound } from '../common.js';

type Decision = 'manual' | 'confirmed' | 'corrected';

interface Resolved {
  field: IntakeField;
  decision: Decision;
  ocrCandidate: string | null;
  confirmedValue: string;
  assetId: string | null;
  mediaLinkId: string | null;
}

const mismatch = () => new UnprocessableEntityException({ code: 'capture_mismatch' });
const assetInvalid = () => new UnprocessableEntityException({ code: 'asset_invalid' });

/** Records what reception confirmed at intake, checked against what the visit actually saved. */
@Injectable()
export class CapturesService {
  async create(
    tx: Tx,
    actor: Actor,
    visitId: string,
    body: CreateCapturesRequest,
  ): Promise<CapturesResponse> {
    const [visit] = await tx
      .select({
        locationId: serviceVisit.locationId,
        status: serviceVisit.status,
        odometerKm: serviceVisit.odometerKm,
        normalizedPlate: vehicle.normalizedPlate,
        normalizedVin: vehicle.normalizedVin,
      })
      .from(serviceVisit)
      .innerJoin(
        vehicle,
        and(eq(vehicle.tenantId, serviceVisit.tenantId), eq(vehicle.id, serviceVisit.vehicleId)),
      )
      .where(eq(serviceVisit.id, visitId))
      .for('update', { of: serviceVisit });
    if (!visit) throw notFound();
    if (actor.activeLocationId !== visit.locationId) {
      throw new ForbiddenException({ code: 'wrong_location' });
    }
    if (visit.status !== 'open') throw conflict('visit_not_open');

    const fields = body.captures.map((item) => item.field);
    const existing = await tx
      .select({ id: intakeCapture.id })
      .from(intakeCapture)
      .where(and(eq(intakeCapture.visitId, visitId), inArray(intakeCapture.fieldName, fields)));
    if (existing.length > 0) throw conflict('capture_exists');

    const resolved: Resolved[] = [];
    for (const item of body.captures) {
      const value = this.confirm(item.field, item.confirmedValue, visit);
      const candidate = this.candidate(item.field, item.ocrCandidate);
      const decision: Decision =
        candidate === null ? 'manual' : candidate === value ? 'confirmed' : 'corrected';
      const assetId = item.mediaLinkId ? await this.assetOf(tx, visitId, item.mediaLinkId) : null;
      resolved.push({
        field: item.field,
        decision,
        ocrCandidate: candidate,
        confirmedValue: value,
        assetId,
        mediaLinkId: item.mediaLinkId,
      });
    }

    const rows = await tx
      .insert(intakeCapture)
      .values(
        resolved.map((r) => ({
          tenantId: actor.tenantId,
          visitId,
          assetId: r.assetId,
          fieldName: r.field,
          ocrCandidate: r.ocrCandidate,
          confirmedValue: r.confirmedValue,
          decision: r.decision,
          confirmedByMembershipId: actor.membershipId,
        })),
      )
      .returning();
    const links = new Map(resolved.map((r) => [r.field, r.mediaLinkId]));
    const items: CaptureView[] = rows
      .map((row) => ({
        id: row.id,
        field: row.fieldName as IntakeField,
        decision: row.decision as Decision,
        ocrCandidate: row.ocrCandidate,
        confirmedValue: row.confirmedValue,
        mediaLinkId: links.get(row.fieldName as IntakeField) ?? null,
        confirmedAt: row.confirmedAt.toISOString(),
      }))
      .sort((a, b) => a.field.localeCompare(b.field));
    return { items };
  }

  /** The value the visit saved, in the form it is stored; throws when the confirmation disagrees. */
  private confirm(
    field: IntakeField,
    raw: string,
    visit: { odometerKm: number | null; normalizedPlate: string; normalizedVin: string | null },
  ): string {
    if (field === 'plate') {
      const value = normalizePlate(raw);
      if (value === '' || value !== visit.normalizedPlate) throw mismatch();
      return value;
    }
    if (field === 'vin') {
      const value = normalizeVin(raw);
      if (!visit.normalizedVin || value !== visit.normalizedVin) throw mismatch();
      return value;
    }
    const value = raw.trim();
    if (!/^\d+$/.test(value) || visit.odometerKm === null || Number(value) !== visit.odometerKm) {
      throw mismatch();
    }
    return String(visit.odometerKm);
  }

  /** Plate and VIN candidates are compared in the same normalized form as the confirmed value. */
  private candidate(field: IntakeField, raw: string | null): string | null {
    if (raw === null) return null;
    if (field === 'plate') return normalizePlate(raw);
    if (field === 'vin') return normalizeVin(raw);
    return raw.trim();
  }

  /** Resolves a link to its asset: it must be a live intake photo of this very visit. */
  private async assetOf(tx: Tx, visitId: string, linkId: string): Promise<string> {
    const [link] = await tx
      .select({ assetId: visitMedia.assetId })
      .from(visitMedia)
      .where(
        and(
          eq(visitMedia.id, linkId),
          eq(visitMedia.visitId, visitId),
          eq(visitMedia.purpose, 'intake'),
          isNull(visitMedia.voidedAt),
        ),
      )
      .orderBy(asc(visitMedia.createdAt));
    if (!link) throw assetInvalid();
    return link.assetId;
  }
}
