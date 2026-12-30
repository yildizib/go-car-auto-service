import { useTranslation } from 'react-i18next';
import { codeOf } from '../auth/error-message.js';

const KNOWN = new Set([
  'template_code_taken',
  'draft_exists',
  'revision_not_draft',
  'revision_incomplete',
  'version_conflict',
  'template_archived',
]);

/** Maps a template failure to its translated message. */
export function useTemplateErrorMessage(): (error: unknown) => string {
  const { t } = useTranslation();
  return (error) => {
    const code = codeOf(error);
    return code && KNOWN.has(code) ? t(`templates.errors.${code}`) : t('templates.errors.generic');
  };
}
