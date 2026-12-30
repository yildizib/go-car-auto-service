export type SessionState = 'active' | 'ended' | 'expired';

/** Ended wins over expired; a session is expired from its expiry instant on. */
export function sessionState(
  row: { endedAt: Date | null; expiresAt: Date },
  now: Date,
): SessionState {
  if (row.endedAt) return 'ended';
  return row.expiresAt.getTime() > now.getTime() ? 'active' : 'expired';
}
