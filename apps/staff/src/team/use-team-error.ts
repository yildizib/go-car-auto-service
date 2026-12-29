import { useTranslation } from 'react-i18next';
import { codeOf } from '../auth/error-message.js';

const KNOWN = new Set([
  'last_admin',
  'protected_role',
  'version_conflict',
  'login_taken',
  'shared_login',
  'location_inactive',
]);

/** Maps a team-administration failure to its translated message. */
export function useTeamErrorMessage(): (error: unknown) => string {
  const { t } = useTranslation();
  return (error) => {
    const code = codeOf(error);
    return code && KNOWN.has(code) ? t(`team.errors.${code}`) : t('team.errors.generic');
  };
}
