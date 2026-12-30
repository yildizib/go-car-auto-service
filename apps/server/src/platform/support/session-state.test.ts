import { describe, expect, it } from 'vitest';
import { sessionState } from './session-state.js';

const now = new Date('2027-01-07T10:00:00Z');
const future = new Date('2027-01-07T11:00:00Z');
const past = new Date('2027-01-07T09:00:00Z');

describe('sessionState', () => {
  it('is active before expiry and not ended', () => {
    expect(sessionState({ endedAt: null, expiresAt: future }, now)).toBe('active');
  });
  it('is expired exactly at the expiry instant', () => {
    expect(sessionState({ endedAt: null, expiresAt: now }, now)).toBe('expired');
  });
  it('is ended when ended early', () => {
    expect(sessionState({ endedAt: past, expiresAt: future }, now)).toBe('ended');
  });
  it('ended wins over expired', () => {
    expect(sessionState({ endedAt: past, expiresAt: past }, now)).toBe('ended');
  });
});
