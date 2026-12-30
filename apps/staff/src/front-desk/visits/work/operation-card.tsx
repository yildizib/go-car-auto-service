import {
  useAddPart,
  useUpdateChecklistItem,
  useVoidOperation,
  useVoidPart,
  type OperationView,
} from '@ge/api-client';
import { Button, StatusBadge } from '@ge/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatInstant } from '../../../time/local-time.js';
import { ChecklistItemRow } from './checklist-item-row.js';
import { ConfirmBar } from './confirm-bar.js';
import { PartForm } from './part-form.js';
import { pickLabel, useWorkErrorMessage } from './use-work-error.js';

export interface WorkAccess {
  /** The visit is open. */
  writable: boolean;
  can: (permission: string) => boolean;
}

/** One operation with its checklist, parts and the actions the user may take. */
export function OperationCard({
  visitId,
  operation,
  access,
  onChanged,
}: {
  visitId: string;
  operation: OperationView;
  access: WorkAccess;
  onChanged: () => void;
}) {
  const { t, i18n } = useTranslation();
  const message = useWorkErrorMessage();
  const [error, setError] = useState<string | null>(null);
  const [confirmVoid, setConfirmVoid] = useState(false);
  const [voidingPart, setVoidingPart] = useState<string | null>(null);
  const updateItem = useUpdateChecklistItem({ mutation: { gcTime: 0 } });
  const addPart = useAddPart({ mutation: { gcTime: 0 } });
  const voidPart = useVoidPart({ mutation: { gcTime: 0 } });
  const voidOperation = useVoidOperation({ mutation: { gcTime: 0 } });

  const voided = operation.voidedAt !== null;
  const open = access.writable && !voided;
  const title = operation.titles
    ? pickLabel(operation.titles, i18n.language)
    : (operation.title ?? '');
  const handlers = {
    onSuccess: () => {
      setError(null);
      onChanged();
    },
    onError: (e: unknown) => {
      setError(message(e));
      onChanged();
    },
  };

  return (
    <article aria-label={title} className="grid gap-2.5 rounded-lg bg-surface p-4 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{title}</strong>
        {voided ? <StatusBadge tone="info">{t('work.voidedBadge')}</StatusBadge> : null}
      </div>
      <p className="text-xs text-ink-2">
        {t('work.createdBy', { name: operation.createdBy })} ·{' '}
        {formatInstant(operation.createdAt, i18n.language)}
      </p>
      {operation.note ? <p className="text-sm">{operation.note}</p> : null}

      {operation.items.length > 0 ? (
        <>
          <h4 className="text-xs font-extrabold">{t('work.checklist')}</h4>
          <ul className="grid gap-1.5">
            {operation.items.map((item) => (
              <ChecklistItemRow
                key={item.id}
                item={item}
                editable={open && access.can('checklist.update')}
                pending={updateItem.isPending}
                onSet={(status, reason) =>
                  updateItem.mutate(
                    {
                      id: visitId,
                      opId: operation.id,
                      itemId: item.id,
                      data: { version: item.version, status, ...(reason ? { reason } : {}) },
                    },
                    handlers,
                  )
                }
              />
            ))}
          </ul>
        </>
      ) : null}

      <h4 className="text-xs font-extrabold">{t('work.parts')}</h4>
      {operation.parts.length === 0 ? <p className="text-sm">{t('work.noParts')}</p> : null}
      <ul className="grid gap-1.5">
        {operation.parts.map((part) => (
          <li key={part.id} className="rounded-md bg-bg p-2.5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={part.voidedAt ? 'line-through' : undefined}>
                <span>{part.partName}</span>
                {part.partCode ? ` (${part.partCode})` : ''} × {part.quantity}
              </span>
              {part.voidedAt ? (
                <StatusBadge tone="info">{t('work.partVoided')}</StatusBadge>
              ) : open && access.can('operation.update_open') ? (
                <Button size="sm" variant="soft" onClick={() => setVoidingPart(part.id)}>
                  {t('work.void')}
                </Button>
              ) : null}
            </div>
            <p className="text-xs text-ink-2">
              {part.addedBy} · {formatInstant(part.createdAt, i18n.language)}
            </p>
            {voidingPart === part.id ? (
              <ConfirmBar
                title={t('work.voidPartTitle')}
                body={t('work.voidPartBody')}
                pending={voidPart.isPending}
                onCancel={() => setVoidingPart(null)}
                onConfirm={() =>
                  voidPart.mutate(
                    {
                      id: visitId,
                      opId: operation.id,
                      partId: part.id,
                      data: { version: part.version },
                    },
                    {
                      ...handlers,
                      onSettled: () => setVoidingPart(null),
                    },
                  )
                }
              />
            ) : null}
          </li>
        ))}
      </ul>
      {open && access.can('operation.update_open') ? (
        <PartForm
          pending={addPart.isPending}
          onAdd={(data) => addPart.mutate({ id: visitId, opId: operation.id, data }, handlers)}
        />
      ) : null}

      {open && access.can('operation.void_open') ? (
        <div>
          <Button size="sm" variant="soft" onClick={() => setConfirmVoid(true)}>
            {t('work.void')}
          </Button>
        </div>
      ) : null}
      {confirmVoid ? (
        <ConfirmBar
          title={t('work.voidOperationTitle')}
          body={t('work.voidOperationBody')}
          pending={voidOperation.isPending}
          onCancel={() => setConfirmVoid(false)}
          onConfirm={() =>
            voidOperation.mutate(
              { id: visitId, opId: operation.id, data: { version: operation.version } },
              { ...handlers, onSettled: () => setConfirmVoid(false) },
            )
          }
        />
      ) : null}
      {error ? (
        <p role="alert" className="text-xs font-semibold text-err-ink">
          {error}
        </p>
      ) : null}
    </article>
  );
}
