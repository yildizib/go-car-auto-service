import {
  createIntakeCaptures,
  getGetVehicleQueryKey,
  useGetCustomer,
  useGetVehicle,
  useOpenVisit,
  uploadVisitMedia,
  useSetVehicleCustomer,
  type IntakeField,
  type OpenVisitRequest,
} from '@ge/api-client';
import { Button } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { codeOf } from '../../auth/error-message.js';
import { useSession } from '../../auth/use-session.js';
import { useFrontDeskErrorMessage } from '../use-front-desk-error.js';
import { toRequest, type Taken } from './scan/capture-state.js';
import { StepCustomer } from './step-customer.js';
import { StepHandover } from './step-handover.js';
import { StepVehicle } from './step-vehicle.js';

type Props = {
  appointmentId?: string | undefined;
  customerId?: string | undefined;
  vehicleId?: string | undefined;
};

/** Customer → vehicle → handover. An appointment arrives with customer and vehicle already chosen. */
export function IntakeWizard(props: Props) {
  const { t } = useTranslation();
  const errorMessage = useFrontDeskErrorMessage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [customerId, setCustomerId] = useState(props.customerId);
  const [vehicleId, setVehicleId] = useState(props.vehicleId);
  const [vehicleTaken, setVehicleTaken] = useState<Taken>({});
  const [attach, setAttach] = useState<{ visitId: string; taken: Taken; failed: boolean } | null>(
    null,
  );
  const links = useRef<Partial<Record<IntakeField, string>>>({});
  const { session } = useSession();
  const canMedia = session?.permissions.includes('media.add') ?? false;
  const customer = useGetCustomer(customerId ?? '', { query: { enabled: Boolean(customerId) } });
  const vehicle = useGetVehicle(vehicleId ?? '', { query: { enabled: Boolean(vehicleId) } });
  const open = useOpenVisit({ mutation: { gcTime: 0 } });
  const setPrimary = useSetVehicleCustomer({ mutation: { gcTime: 0 } });

  const failure = open.error ?? setPrimary.error;
  const notCurrent = codeOf(open.error) === 'customer_not_current';

  const goToVisit = (visitId: string) => navigate({ to: '/visits/$visitId', params: { visitId } });

  /** Uploads the held photos once each, then records what was scanned against what was saved. */
  const attachCaptures = async (visitId: string, taken: Taken) => {
    const fields = (['plate', 'vin', 'odometer'] as const).filter((f) => taken[f]?.held);
    if (canMedia) {
      for (const field of fields) {
        const held = taken[field]?.held;
        if (!held || links.current[field]) continue;
        const file = new File([held.file], `${field}.jpg`, {
          type: held.file.type || 'image/jpeg',
        });
        links.current[field] = (await uploadVisitMedia(visitId, file)).id;
      }
    }
    const request = toRequest(taken, links.current);
    if (!request) return;
    try {
      await createIntakeCaptures(visitId, request);
    } catch (error) {
      if (codeOf(error) !== 'capture_exists') throw error;
    }
  };

  const runAttach = async (visitId: string, taken: Taken) => {
    setAttach({ visitId, taken, failed: false });
    try {
      await attachCaptures(visitId, taken);
      await goToVisit(visitId);
    } catch {
      setAttach({ visitId, taken, failed: true });
    }
  };

  const submit = (body: OpenVisitRequest, handoverTaken: Taken) =>
    open
      .mutateAsync({ data: body })
      .then(async (detail) => {
        const taken = { ...vehicleTaken, ...handoverTaken };
        if (toRequest(taken, {})) await runAttach(detail.visit.id, taken);
        else await goToVisit(detail.visit.id);
      })
      .catch(() => undefined);

  const makePrimary = () => {
    if (!customerId || !vehicle.data) return;
    setPrimary.mutate(
      { id: vehicle.data.id, data: { customerId, version: vehicle.data.version } },
      {
        onSuccess: () => {
          open.reset();
          void queryClient.invalidateQueries({ queryKey: getGetVehicleQueryKey(vehicle.data.id) });
        },
      },
    );
  };

  const reset = () => {
    open.reset();
    setPrimary.reset();
  };

  return (
    <section className="grid gap-3" aria-label={t('frontDesk.intake.title')}>
      <h2 className="text-2xl font-extrabold">{t('frontDesk.intake.title')}</h2>

      {customerId ? (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <strong>{t('frontDesk.intake.summaryCustomer')}:</strong>
          {customer.data?.displayName ?? t('frontDesk.common.loading')}
          {props.customerId ? null : (
            <Button
              variant="soft"
              size="sm"
              onClick={() => {
                reset();
                setCustomerId(undefined);
                setVehicleId(undefined);
              }}
            >
              {t('frontDesk.intake.change')}
            </Button>
          )}
        </p>
      ) : (
        <>
          <h3 className="text-sm font-extrabold">{t('frontDesk.intake.stepCustomer')}</h3>
          <StepCustomer key="step-customer" onPick={setCustomerId} />
        </>
      )}

      {customerId && vehicleId ? (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <strong>{t('frontDesk.intake.summaryVehicle')}:</strong>
          {vehicle.data
            ? [vehicle.data.plate, vehicle.data.make, vehicle.data.model].filter(Boolean).join(' ')
            : t('frontDesk.common.loading')}
          {props.vehicleId ? null : (
            <Button
              variant="soft"
              size="sm"
              onClick={() => {
                reset();
                setVehicleId(undefined);
              }}
            >
              {t('frontDesk.intake.change')}
            </Button>
          )}
        </p>
      ) : null}

      {customerId && !vehicleId ? (
        <>
          <h3 className="text-sm font-extrabold">{t('frontDesk.intake.stepVehicle')}</h3>
          <StepVehicle
            key="step-vehicle"
            customerId={customerId}
            onPick={(id, taken) => {
              setVehicleTaken(taken);
              setVehicleId(id);
            }}
          />
        </>
      ) : null}

      {attach ? (
        <div role="status" className="grid gap-2 text-sm font-semibold">
          {attach.failed ? (
            <>
              <p role="alert" className="text-err-ink">
                {t('frontDesk.scan.attach.failed')}
              </p>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => void runAttach(attach.visitId, attach.taken)}>
                  {t('frontDesk.scan.attach.retry')}
                </Button>
                <Button variant="soft" size="sm" onClick={() => void goToVisit(attach.visitId)}>
                  {t('frontDesk.scan.attach.skip')}
                </Button>
              </div>
            </>
          ) : (
            <p>{t('frontDesk.scan.attach.saving')}</p>
          )}
        </div>
      ) : null}

      {!attach && customerId && vehicleId && customer.data ? (
        <>
          <h3 className="text-sm font-extrabold">{t('frontDesk.intake.stepHandover')}</h3>
          {failure ? (
            <div role="alert" className="grid gap-2 text-sm font-semibold text-err-ink">
              <p>{errorMessage(failure)}</p>
              {notCurrent ? (
                <div>
                  <Button
                    variant="soft"
                    size="sm"
                    disabled={setPrimary.isPending || !vehicle.data}
                    onClick={makePrimary}
                  >
                    {t('frontDesk.intake.makePrimary')}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
          <StepHandover
            key="step-handover"
            customerId={customerId}
            vehicleId={vehicleId}
            appointmentId={props.appointmentId}
            customer={customer.data}
            pending={open.isPending}
            onSubmit={submit}
          />
        </>
      ) : null}
    </section>
  );
}
