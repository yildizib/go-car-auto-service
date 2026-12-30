import { describe, expect, it } from 'vitest';
import { decide, toRequest, type Taken } from './capture-state.js';

const photo = new Blob([new Uint8Array([1])]);
const LINK = '11111111-1111-4111-8111-111111111111';

describe('decide', () => {
  it('is null for an untouched field', () => {
    expect(decide(undefined, '')).toBeNull();
    expect(decide({ file: photo, candidate: '34ABC123' }, '  ')).toBeNull();
  });
  it('is manual when typed without a scan or when the scan found nothing', () => {
    expect(decide(undefined, '34ABC123')).toBe('manual');
    expect(decide({ file: photo, candidate: null }, '34ABC123')).toBe('manual');
  });
  it('is confirmed when the value equals the candidate and corrected after an edit', () => {
    expect(decide({ file: photo, candidate: '34ABC123' }, '34ABC123')).toBe('confirmed');
    expect(decide({ file: photo, candidate: '34ABC123' }, '34ABC124')).toBe('corrected');
  });
});

describe('toRequest', () => {
  const taken: Taken = {
    plate: { held: { file: photo, candidate: '34ABC123' }, value: '34ABC123' },
    vin: { held: { file: photo, candidate: 'X' }, value: 'WVWZZZ1JZXW000001' },
    odometer: { held: undefined, value: '1200' },
  };
  it('lists only scanned fields with their decision, candidate and link', () => {
    expect(toRequest(taken, { plate: LINK })).toEqual({
      captures: [
        {
          field: 'plate',
          decision: 'confirmed',
          ocrCandidate: '34ABC123',
          confirmedValue: '34ABC123',
          mediaLinkId: LINK,
        },
        {
          field: 'vin',
          decision: 'corrected',
          ocrCandidate: 'X',
          confirmedValue: 'WVWZZZ1JZXW000001',
          mediaLinkId: null,
        },
      ],
    });
  });
  it('is null when nothing was scanned', () => {
    expect(toRequest({ odometer: { held: undefined, value: '5' } }, {})).toBeNull();
  });
});
