import { Button, TextField } from '@ge/ui';
import { useTranslation } from 'react-i18next';

export type ItemDraft = { labelTr: string; labelEn: string; labelEs: string };
export type ContentDraft = {
  titleTr: string;
  titleEn: string;
  titleEs: string;
  suggestAtKm: string;
  items: ItemDraft[];
};

export const EMPTY_ITEM: ItemDraft = { labelTr: '', labelEn: '', labelEs: '' };
export const EMPTY_CONTENT: ContentDraft = {
  titleTr: '',
  titleEn: '',
  titleEs: '',
  suggestAtKm: '',
  items: [],
};

/** Publishing needs all three titles and at least one fully labelled item. */
export function isComplete(c: ContentDraft): boolean {
  const filled = (s: string) => s.trim().length > 0;
  return (
    filled(c.titleTr) &&
    filled(c.titleEn) &&
    filled(c.titleEs) &&
    c.items.length > 0 &&
    c.items.every((i) => filled(i.labelTr) && filled(i.labelEn) && filled(i.labelEs))
  );
}

/** Request body content; an empty or invalid threshold means "no threshold". */
export function toRequest(c: ContentDraft) {
  const km = Number.parseInt(c.suggestAtKm, 10);
  return {
    titleTr: c.titleTr.trim(),
    titleEn: c.titleEn.trim(),
    titleEs: c.titleEs.trim(),
    suggestAtKm: Number.isFinite(km) && km > 0 ? km : null,
    items: c.items.map((i) => ({
      labelTr: i.labelTr.trim(),
      labelEn: i.labelEn.trim(),
      labelEs: i.labelEs.trim(),
    })),
  };
}

const LANGS = [
  ['TR', 'labelTr'],
  ['EN', 'labelEn'],
  ['ES', 'labelEs'],
] as const;

type Props = { value: ContentDraft; onChange: (next: ContentDraft) => void };

/** Editable titles, threshold and the ordered item list (all three languages together). */
export function TemplateFields({ value, onChange }: Props) {
  const { t } = useTranslation();
  const set = (patch: Partial<ContentDraft>) => onChange({ ...value, ...patch });
  const setItem = (index: number, patch: Partial<ItemDraft>) =>
    set({ items: value.items.map((it, i) => (i === index ? { ...it, ...patch } : it)) });
  const move = (index: number, by: -1 | 1) => {
    const items = [...value.items];
    const [moved] = items.splice(index, 1);
    if (!moved) return;
    items.splice(index + by, 0, moved);
    set({ items });
  };

  return (
    <div className="grid gap-3">
      <TextField
        label={t('templates.titleTr')}
        value={value.titleTr}
        onChange={(e) => set({ titleTr: e.target.value })}
      />
      <TextField
        label={t('templates.titleEn')}
        value={value.titleEn}
        onChange={(e) => set({ titleEn: e.target.value })}
      />
      <TextField
        label={t('templates.titleEs')}
        value={value.titleEs}
        onChange={(e) => set({ titleEs: e.target.value })}
      />
      <TextField
        label={t('templates.suggestAtKm')}
        inputMode="numeric"
        value={value.suggestAtKm}
        onChange={(e) => set({ suggestAtKm: e.target.value.replace(/\D/g, '') })}
      />
      <p className="text-xs font-bold text-ink-2">{t('templates.items')}</p>
      <ol className="grid gap-2">
        {value.items.map((item, index) => {
          const n = index + 1;
          return (
            // Items have no stable id until saved; position is their identity here.
            <li key={index} className="grid gap-2 rounded-md bg-bg p-3">
              {LANGS.map(([lang, field]) => (
                <TextField
                  key={field}
                  label={t('templates.itemLabel', { n, lang })}
                  value={item[field]}
                  onChange={(e) => setItem(index, { [field]: e.target.value })}
                />
              ))}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="soft"
                  size="sm"
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  {t('templates.moveUp', { n })}
                </Button>
                <Button
                  type="button"
                  variant="soft"
                  size="sm"
                  disabled={index === value.items.length - 1}
                  onClick={() => move(index, 1)}
                >
                  {t('templates.moveDown', { n })}
                </Button>
                <Button
                  type="button"
                  variant="soft"
                  size="sm"
                  onClick={() => set({ items: value.items.filter((_, i) => i !== index) })}
                >
                  {t('templates.removeItem', { n })}
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
      <div>
        <Button
          type="button"
          variant="soft"
          size="sm"
          onClick={() => set({ items: [...value.items, { ...EMPTY_ITEM }] })}
        >
          {t('templates.addItem')}
        </Button>
      </div>
    </div>
  );
}
