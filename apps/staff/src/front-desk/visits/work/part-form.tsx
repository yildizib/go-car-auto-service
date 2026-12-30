import { Button, TextField } from '@ge/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

const validQuantity = (raw: string): number | null => {
  const n = Number(raw.replace(',', '.'));
  if (raw.trim() === '' || !Number.isFinite(n) || n <= 0 || n > 100000) return null;
  return Math.abs(n * 100 - Math.round(n * 100)) < 1e-6 ? n : null;
};

/** Records a replaced part: name, quantity and an optional code. */
export function PartForm({
  pending,
  onAdd,
}: {
  pending: boolean;
  onAdd: (part: { partName: string; partCode?: string; quantity: number }) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [quantity, setQuantity] = useState('');
  const parsed = validQuantity(quantity);
  const invalid = quantity.trim() !== '' && parsed === null;
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (parsed === null || name.trim() === '') return;
        onAdd({
          partName: name.trim(),
          ...(code.trim() === '' ? {} : { partCode: code.trim() }),
          quantity: parsed,
        });
        setName('');
        setCode('');
        setQuantity('');
      }}
    >
      <TextField
        label={t('work.partName')}
        value={name}
        maxLength={200}
        onChange={(e) => setName(e.target.value)}
      />
      <TextField
        label={t('work.partCode')}
        value={code}
        maxLength={100}
        onChange={(e) => setCode(e.target.value)}
      />
      <TextField
        label={t('work.quantity')}
        inputMode="decimal"
        value={quantity}
        error={invalid ? t('work.quantityInvalid') : undefined}
        onChange={(e) => setQuantity(e.target.value)}
      />
      <div>
        <Button type="submit" size="sm" disabled={pending || name.trim() === '' || parsed === null}>
          {t('work.addPart')}
        </Button>
      </div>
    </form>
  );
}
