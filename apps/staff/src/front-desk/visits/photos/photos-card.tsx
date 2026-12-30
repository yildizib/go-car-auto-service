import {
  getGetVisitQueryKey,
  getListVisitMediaQueryKey,
  useListOperations,
  useListVisitMedia,
  useVoidVisitMedia,
  uploadVisitMedia,
} from '@ge/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { pickLabel } from '../work/use-work-error.js';
import { PhotoForm } from './photo-form.js';
import { PhotoItem } from './photo-item.js';
import { usePhotoErrorMessage } from './use-photo-error.js';

/** Photos of a visit. Adding and voiding need an open visit and the matching keys. */
export function PhotosCard({
  visitId,
  editable,
  canAdd,
  canVoid,
}: {
  visitId: string;
  editable: boolean;
  canAdd: boolean;
  canVoid: boolean;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const errorMessage = usePhotoErrorMessage();
  const media = useListVisitMedia(visitId);
  const operations = useListOperations(visitId);
  const voidMedia = useVoidVisitMedia({ mutation: { gcTime: 0 } });
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const upload = useMutation({
    mutationFn: (input: { file: File; operationId: string | undefined }) =>
      uploadVisitMedia(visitId, input.file, input.operationId),
  });

  const live = (operations.data?.operations ?? []).filter((op) => op.voidedAt === null);
  const label = (op: (typeof live)[number]) =>
    op.titles ? pickLabel(op.titles, i18n.language) : (op.title ?? '');
  const byId = new Map((operations.data?.operations ?? []).map((op) => [op.id, op]));
  const targetOf = (operationId: string | null) => {
    if (operationId === null) return t('photos.targetIntake');
    const op = byId.get(operationId);
    return t('photos.targetOperation', { title: op ? label(op) : '' });
  };
  // The visit detail carries the timeline, which gains a media event on every change.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: getListVisitMediaQueryKey(visitId) }),
      queryClient.invalidateQueries({ queryKey: getGetVisitQueryKey(visitId) }),
    ]);

  return (
    <section
      className="grid content-start gap-2 rounded-xl bg-surface p-4 shadow-card"
      aria-label={t('photos.title')}
    >
      <h3 className="text-sm font-extrabold">{t('photos.title')}</h3>
      {media.isPending ? <p className="text-sm">{t('photos.loading')}</p> : null}
      {media.data && media.data.media.length === 0 ? (
        <p className="text-sm">{t('photos.empty')}</p>
      ) : null}
      {media.data?.media.map((item) => (
        <PhotoItem
          key={item.id}
          linkId={item.id}
          target={targetOf(item.operationId)}
          addedBy={item.addedBy}
          createdAt={item.createdAt}
          canVoid={editable && canVoid}
          pending={voidMedia.isPending}
          onVoid={(reason) =>
            voidMedia.mutate(
              { id: visitId, linkId: item.id, data: { reason } },
              {
                onSuccess: () => {
                  setError(null);
                  void refresh();
                },
                onError: (e) => setError(errorMessage(e)),
              },
            )
          }
        />
      ))}
      {status ? (
        <p role="status" className="rounded-md bg-ok-bg p-2 text-sm font-bold text-ok-ink">
          {status}
        </p>
      ) : null}
      {!editable ? (
        <p className="rounded-md bg-warn-bg p-2 text-sm font-semibold text-warn-ink">
          {t('photos.locked')}
        </p>
      ) : !canAdd ? (
        <p className="rounded-md bg-warn-bg p-2 text-sm font-semibold text-warn-ink">
          {t('photos.noPermission')}
        </p>
      ) : (
        <PhotoForm
          targets={live.map((op) => ({ id: op.id, label: label(op) }))}
          pending={upload.isPending}
          error={error}
          onSubmit={(file, operationId) => {
            setStatus(null);
            setError(null);
            upload.mutate(
              { file, operationId },
              {
                onSuccess: () => {
                  setStatus(t('photos.added'));
                  void refresh();
                },
                onError: (e) => setError(errorMessage(e)),
              },
            );
          }}
        />
      )}
    </section>
  );
}
