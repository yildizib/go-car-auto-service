import { describe, expect, it } from 'vitest';
import type { TemplateSuggestionEntry } from '@ge/contracts';
import { suggestTemplates } from './suggestions.js';

const entry = (code: string, km: number | null): TemplateSuggestionEntry => ({
  templateCode: code,
  revisionId: `00000000-0000-4000-8000-${code
    .padStart(12, '0')
    .slice(-12)
    .replace(/[^0-9a-f]/gi, '0')}`,
  revisionNo: 1,
  titles: { tr: code, en: code, es: code },
  suggestAtKm: km,
  itemCount: 1,
});

const A = entry('A-15K', 15000);
const B = entry('B-30K', 30000);
const C = entry('C-NONE', null);
const all = [B, C, A];
const codes = (list: TemplateSuggestionEntry[]) => list.map((e) => e.templateCode);

describe('suggestTemplates', () => {
  it('suggests nothing below the lowest threshold', () => {
    const r = suggestTemplates(all, 14999);
    expect(r.suggested).toBeNull();
    expect(codes(r.others)).toEqual(['A-15K', 'B-30K', 'C-NONE']);
  });

  it('suggests the threshold that equals the reading', () => {
    expect(suggestTemplates(all, 15000).suggested?.templateCode).toBe('A-15K');
  });

  it('suggests the highest threshold not above the reading', () => {
    const r = suggestTemplates(all, 29999);
    expect(r.suggested?.templateCode).toBe('A-15K');
    expect(codes(r.others)).toEqual(['B-30K', 'C-NONE']);
  });

  it('suggests the highest threshold when the reading is above all', () => {
    expect(suggestTemplates(all, 32000).suggested?.templateCode).toBe('B-30K');
  });

  it('suggests nothing without a reading', () => {
    const r = suggestTemplates(all, null);
    expect(r.suggested).toBeNull();
    expect(codes(r.others)).toEqual(['A-15K', 'B-30K', 'C-NONE']);
  });

  it('never suggests a template without a threshold', () => {
    const r = suggestTemplates([C], 999999);
    expect(r.suggested).toBeNull();
    expect(codes(r.others)).toEqual(['C-NONE']);
  });

  it('breaks a tie by the lower folded code', () => {
    const x = entry('Yağ-2', 20000);
    const y = entry('yag-1', 20000);
    const r = suggestTemplates([x, y], 25000);
    expect(r.suggested?.templateCode).toBe('yag-1');
    expect(codes(r.others)).toEqual(['Yağ-2']);
  });
});
