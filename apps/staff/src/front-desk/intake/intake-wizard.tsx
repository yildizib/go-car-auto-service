import {
  getGetVehicleQueryKey,
  useGetCustomer,
  useGetVehicle,
  useOpenVisit,
  useSetVehicleCustomer,
  type OpenVisitRequest,
} from '@ge/api-client';
import { Button } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { codeOf } from '../../auth/error-message.js';
import { useFrontDeskErrorMessage } from '../use-front-desk-error.js';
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
  const customer = useGetCustomer(customerId ?? '', { query: { enabled: Boolean(customerId) } });
  const vehicle = useGetVehicle(vehicleId ?? '', { query: { enabled: Boolean(vehicleId) } });
  const open = useOpenVisit({ mutation: { gcTime: 0 } });
  const setPrimary = useSetVehicleCustomer({ mutation: { gcTime: 0 } });

  const failure = open.error ?? setPrimary.error;
  const notCurrent = codeOf(open.error) === 'customer_not_current';

  const submit = (body: OpenVisitRequest) =>
    open
      .mutateAsync({ data: body })
      .then((detail) => navigate({ to: '/visits/$visitId', params: { visitId: detail.visit.id } }))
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
          <StepVehicle key="step-vehicle" customerId={customerId} onPick={setVehicleId} />
        </>
      ) : null}

      {customerId && vehicleId && customer.data ? (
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
