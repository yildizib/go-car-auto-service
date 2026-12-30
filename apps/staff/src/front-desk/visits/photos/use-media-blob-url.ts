import { geFetchBlob, visitMediaContentUrl } from '@ge/api-client';
import { useEffect, useState } from 'react';

export interface MediaBlobUrl {
  url: string | null;
  failed: boolean;
}

/** Fetches a stored photo with the auth header and exposes it as an object URL, revoked on unmount. */
export function useMediaBlobUrl(linkId: string): MediaBlobUrl {
  const [state, setState] = useState<MediaBlobUrl>({ url: null, failed: false });
  useEffect(() => {
    let objectUrl: string | null = null;
    let active = true;
    geFetchBlob(visitMediaContentUrl(linkId))
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setState({ url: objectUrl, failed: false });
      })
      .catch(() => {
        if (active) setState({ url: null, failed: true });
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [linkId]);
  return state;
}
