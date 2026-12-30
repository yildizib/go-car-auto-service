import { useTranslation } from 'react-i18next';
import { codeOf } from '../../../auth/error-message.js';

const KNOWN = new Set([
  'version_conflict',
  'visit_not_open',
  'wrong_location',
  'operation_voided',
  'template_unavailable',
  'forbidden',
]);

/** Maps a work failure to its translated message. */
export function useWorkErrorMessage(): (error: unknown) => string {
  const { t } = useTranslation();
  return (error) => {
    const code = codeOf(error);
    return code && KNOWN.has(code) ? t(`work.errors.${code}`) : t('work.errors.generic');
  };
}

/** Picks the text for the active language; anything unknown falls back to English. */
export function pickLabel(labels: { tr: string; en: string; es: string }, language: string) {
  const lang = language.slice(0, 2);
  return lang === 'tr' || lang === 'es' ? labels[lang] : labels.en;
}
