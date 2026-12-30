import { mediaErrorCode } from '@ge/api-client';
import { useTranslation } from 'react-i18next';

/** Maps a failed photo call to its translated message. */
export function usePhotoErrorMessage(): (error: unknown) => string {
  const { t } = useTranslation();
  return (error) => {
    const code = mediaErrorCode(error);
    return t(`photos.errors.${code ?? 'generic'}`);
  };
}
