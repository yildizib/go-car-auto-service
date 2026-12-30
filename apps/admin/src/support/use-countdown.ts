import { useEffect, useState } from 'react';

/** Ticks once a second until `expiresAt`; `expired` flips at zero and the timer stops. */
export function useCountdown(
  expiresAt: string,
  now: () => number = Date.now,
): { remainingMs: number; expired: boolean } {
  const target = Date.parse(expiresAt);
  const [current, setCurrent] = useState(() => now());
  const remainingMs = Math.max(0, target - current);
  const expired = remainingMs === 0;
  useEffect(() => {
    if (expired) return;
    const id = setInterval(() => setCurrent(now()), 1_000);
    return () => clearInterval(id);
  }, [expired, now]);
  return { remainingMs, expired };
}

export function formatRemaining(ms: number): string {
  const total = Math.ceil(ms / 1_000);
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}
