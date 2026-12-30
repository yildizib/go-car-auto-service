import { useSyncExternalStore } from 'react';

/** Prototype breakpoint: the sidebar is shown from this width, the bottom navigation below it. */
export const WIDE_SCREEN_QUERY = '(min-width: 820px)';

function subscribe(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(WIDE_SCREEN_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function snapshot(): boolean {
  // Without matchMedia (old test environments) assume a desktop screen.
  return typeof window.matchMedia === 'function'
    ? window.matchMedia(WIDE_SCREEN_QUERY).matches
    : true;
}

/** True on wide screens; follows window resizing and device rotation. */
export function useWideScreen(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => true);
}
