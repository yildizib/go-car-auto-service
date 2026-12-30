import { describe, expect, it } from 'vitest';
import {
  CreateTemplateRequestSchema,
  DraftContentSchema,
  PublishRequestSchema,
  TemplateCodeSchema,
} from './templates.js';

const content = (over: Record<string, unknown> = {}) => ({
  titleTr: 'Bakım',
  titleEn: 'Service',
  titleEs: 'Servicio',
  suggestAtKm: 15000,
  items: [{ labelTr: 'Yağ', labelEn: 'Oil', labelEs: 'Aceite' }],
  ...over,
});

describe('template contracts', () => {
  it('accepts letters, digits, dash and underscore in a code', () => {
    expect(TemplateCodeSchema.safeParse('YAG-BAKIM').success).toBe(true);
    expect(TemplateCodeSchema.safeParse('Yağ_Bakım1').success).toBe(true);
    for (const bad of ['a', 'has space', '', ' ', 'x'.repeat(41)]) {
      expect(TemplateCodeSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('bounds the mileage threshold', () => {
    const ok = (km: unknown) => DraftContentSchema.safeParse(content({ suggestAtKm: km })).success;
    expect(ok(null)).toBe(true);
    expect(ok(15000)).toBe(true);
    expect(ok(2_000_000)).toBe(true);
    for (const bad of [0, -5, 1.5, 2_000_001]) expect(ok(bad)).toBe(false);
  });

  it('trims text and allows an incomplete draft', () => {
    const parsed = DraftContentSchema.parse(
      content({ titleEs: '   ', items: [{ labelTr: ' x ', labelEn: '', labelEs: '' }] }),
    );
    expect(parsed.titleEs).toBe('');
    expect(parsed.items[0]!.labelTr).toBe('x');
  });

  it('rejects more than 200 items and over-long text', () => {
    const item = { labelTr: 'a', labelEn: 'a', labelEs: 'a' };
    expect(
      DraftContentSchema.safeParse(content({ items: Array.from({ length: 200 }, () => item) }))
        .success,
    ).toBe(true);
    expect(
      DraftContentSchema.safeParse(content({ items: Array.from({ length: 201 }, () => item) }))
        .success,
    ).toBe(false);
    expect(DraftContentSchema.safeParse(content({ titleTr: 'x'.repeat(201) })).success).toBe(false);
  });

  it('create needs a code and content; publish needs an integer version', () => {
    expect(CreateTemplateRequestSchema.safeParse({ code: 'AB', content: content() }).success).toBe(
      true,
    );
    expect(CreateTemplateRequestSchema.safeParse({ content: content() }).success).toBe(false);
    expect(PublishRequestSchema.safeParse({ version: 3 }).success).toBe(true);
    expect(PublishRequestSchema.safeParse({ version: 1.5 }).success).toBe(false);
    expect(PublishRequestSchema.safeParse({}).success).toBe(false);
  });
});
