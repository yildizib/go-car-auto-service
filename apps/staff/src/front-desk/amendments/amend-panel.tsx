import type { VisitView } from '@ge/api-client';
import { Button } from '@ge/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/use-session.js';
import { AmendVehicleForm } from './amend-vehicle-form.js';
import { AmendVisitForm } from './amend-visit-form.js';

/**
 * Amend actions of a closed visit. Each action follows its permission key only; a closed visit
 * proves the vehicle was delivered. The visit amendment also needs the visit's own location.
 */
export function AmendPanel({ visit }: { visit: VisitView }) {
  const { t } = useTranslation();
  const { session } = useSession();
  const [open, setOpen] = useState<'visit' | 'vehicle' | null>(null);
  const granted = session?.permissions ?? [];
  if (visit.status !== 'closed') return null;
  const canVisit =
    granted.includes('visit.amend_closed') && session?.activeLocation?.id === visit.locationId;
  const canVehicle = granted.includes('vehicle.amend_delivered');
  if (!canVisit && !canVehicle) return null;
  const toggle = (which: 'visit' | 'vehicle') => setOpen(open === which ? null : which);
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {canVisit ? (
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={open === 'visit'}
            onClick={() => toggle('visit')}
          >
            {t('amendments.openVisit')}
          </Button>
        ) : null}
        {canVehicle ? (
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={open === 'vehicle'}
            onClick={() => toggle('vehicle')}
          >
            {t('amendments.openVehicle')}
          </Button>
        ) : null}
      </div>
      {open === 'visit' && canVisit ? <AmendVisitForm visit={visit} /> : null}
      {open === 'vehicle' && canVehicle ? (
        <AmendVehicleForm vehicleId={visit.vehicleId} visitId={visit.id} />
      ) : null}
    </div>
  );
}
