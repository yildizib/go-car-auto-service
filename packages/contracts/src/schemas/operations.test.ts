import { describe, expect, it } from 'vitest';
import {
  AddPartRequestSchema,
  CreateOperationRequestSchema,
  UpdateChecklistItemRequestSchema,
} from './operations.js';

const REV = '11111111-1111-4111-8111-111111111111';

describe('operation contracts', () => {
  it('accepts a free operation with a trimmed title and note', () => {
    const r = CreateOperationRequestSchema.safeParse({
      kind: 'free',
      title: ' Brakes ',
      note: ' worn ',
    });
    expect(r.success && r.data).toMatchObject({ kind: 'free', title: 'Brakes', note: 'worn' });
  });

  it('rejects a free operation with a blank or oversized title or note', () => {
    const bad = [
      { kind: 'free', title: '  ', note: 'n' },
      { kind: 'free', title: 'T', note: '  ' },
      { kind: 'free', title: 'x'.repeat(201), note: 'n' },
      { kind: 'free', title: 'T', note: 'x'.repeat(4001) },
      { kind: 'free', title: 'T' },
      { kind: 'free', title: 'T', note: 'n', templateRevisionId: REV },
    ];
    for (const b of bad) expect(CreateOperationRequestSchema.safeParse(b).success).toBe(false);
  });

  it('accepts a maintenance operation and rejects a free title on it', () => {
    expect(
      CreateOperationRequestSchema.safeParse({ kind: 'maintenance', templateRevisionId: REV })
        .success,
    ).toBe(true);
    expect(
      CreateOperationRequestSchema.safeParse({
        kind: 'maintenance',
        templateRevisionId: REV,
        note: 'ok',
      }).success,
    ).toBe(true);
    expect(
      CreateOperationRequestSchema.safeParse({
        kind: 'maintenance',
        templateRevisionId: REV,
        title: 'x',
      }).success,
    ).toBe(false);
    expect(
      CreateOperationRequestSchema.safeParse({ kind: 'maintenance', templateRevisionId: 'nope' })
        .success,
    ).toBe(false);
  });

  it('requires a reason exactly for not_applicable', () => {
    const ok = (b: object) =>
      UpdateChecklistItemRequestSchema.safeParse({ version: 1, ...b }).success;
    expect(ok({ status: 'not_applicable', reason: 'no brakes' })).toBe(true);
    expect(ok({ status: 'not_applicable' })).toBe(false);
    expect(ok({ status: 'not_applicable', reason: '   ' })).toBe(false);
    expect(ok({ status: 'not_applicable', reason: 'x'.repeat(501) })).toBe(false);
    expect(ok({ status: 'done', reason: 'because' })).toBe(false);
    expect(ok({ status: 'done' })).toBe(true);
    expect(ok({ status: 'pending' })).toBe(true);
  });

  it('limits part quantity to positive values with two decimals', () => {
    const q = (quantity: number) =>
      AddPartRequestSchema.safeParse({ partName: 'Filter', quantity }).success;
    for (const bad of [0, -1, 1.234, 100000.01]) expect(q(bad)).toBe(false);
    for (const good of [0.5, 2, 100000, 0.01]) expect(q(good)).toBe(true);
  });

  it('limits part name and code', () => {
    const ok = (b: object) => AddPartRequestSchema.safeParse({ quantity: 1, ...b }).success;
    expect(ok({ partName: 'x'.repeat(201) })).toBe(false);
    expect(ok({ partName: '  ' })).toBe(false);
    expect(ok({ partName: 'F', partCode: 'x'.repeat(101) })).toBe(false);
    expect(ok({ partName: 'F', partCode: 'A-1' })).toBe(true);
    expect(ok({ partName: 'F' })).toBe(true);
  });
});
