import { getGetVisitQueryKey, getListOperationsQueryKey, useListOperations } from '@ge/api-client';
import { Button } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../../auth/use-session.js';
import { AddOperation } from './add-operation.js';
import { OperationCard } from './operation-card.js';

/** Work on a visit: operations oldest first, with controls only while the visit is open. */
export function WorkSection({
  visitId,
  visitStatus,
}: {
  visitId: string;
  visitStatus: 'open' | 'closed' | 'canceled';
}) {
  const { t } = useTranslation();
  const { session } = useSession();
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const list = useListOperations(visitId);
  const can = (permission: string) => session?.permissions.some((p) => p === permission) ?? false;
  const writable = visitStatus === 'open';
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: getListOperationsQueryKey(visitId) });
    void queryClient.invalidateQueries({ queryKey: getGetVisitQueryKey(visitId) });
  };

  return (
    <section className="grid gap-2" aria-label={t('work.title')}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-extrabold">{t('work.title')}</h3>
        {writable && can('operation.create') && !adding ? (
          <Button size="sm" onClick={() => setAdding(true)}>
            {t('work.add')}
          </Button>
        ) : null}
      </div>
      {adding ? (
        <AddOperation
          visitId={visitId}
          canMaintenance={can('checklist.apply')}
          onDone={refresh}
          onClose={() => setAdding(false)}
        />
      ) : null}
      {list.isPending ? <p className="text-sm">{t('work.loading')}</p> : null}
      {list.data && list.data.operations.length === 0 ? (
        <p className="text-sm">{t('work.empty')}</p>
      ) : null}
      {list.data?.operations.map((operation) => (
        <OperationCard
          key={operation.id}
          visitId={visitId}
          operation={operation}
          access={{ writable, can }}
          onChanged={refresh}
        />
      ))}
    </section>
  );
}
