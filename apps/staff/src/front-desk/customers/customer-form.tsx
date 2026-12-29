import type { CreateCustomerRequest } from '@ge/api-client';
import { Button, TextField } from '@ge/ui';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

type Props = {
  pending: boolean;
  onSubmit: (body: CreateCustomerRequest) => void;
  onCancel: () => void;
};

type Invalid = 'name' | 'contact' | null;

/** Creates a person or an organization; an organization must name a primary contact. */
export function CustomerForm({ pending, onSubmit, onCancel }: Props) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<'person' | 'organization'>('person');
  const [displayName, setDisplayName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [invalid, setInvalid] = useState<Invalid>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!displayName.trim()) return setInvalid('name');
    if (kind === 'organization' && !contactName.trim()) return setInvalid('contact');
    setInvalid(null);
    const hasContact = Boolean(contactName.trim() || phone.trim() || email.trim());
    onSubmit({
      kind,
      displayName: displayName.trim(),
      contacts: hasContact
        ? [
            {
              name: contactName.trim() || displayName.trim(),
              phone: phone.trim() || null,
              email: email.trim() || null,
              isPrimary: true,
            },
          ]
        : [],
    });
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-3 rounded-lg bg-surface p-4 shadow-card">
      <fieldset className="grid gap-1">
        <legend className="text-xs font-bold text-ink-2">
          {t('frontDesk.customers.kind.label')}
        </legend>
        <div className="flex gap-4">
          {(['person', 'organization'] as const).map((k) => (
            <label key={k} className="flex items-center gap-2 text-sm">
              <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
              {t(`frontDesk.customers.kind.${k}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <TextField
        label={t('frontDesk.customers.displayName')}
        value={displayName}
        onChange={(e) => setDisplayName(e.target.value)}
        error={invalid === 'name' ? t('frontDesk.customers.errors.nameRequired') : undefined}
      />
      <TextField
        label={t('frontDesk.customers.contactName')}
        value={contactName}
        onChange={(e) => setContactName(e.target.value)}
        error={invalid === 'contact' ? t('frontDesk.customers.errors.contactRequired') : undefined}
      />
      <TextField
        label={t('frontDesk.customers.contactPhone')}
        type="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
      />
      <TextField
        label={t('frontDesk.customers.contactEmail')}
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {t('frontDesk.common.save')}
        </Button>
        <Button type="button" variant="soft" size="sm" onClick={onCancel}>
          {t('frontDesk.common.cancel')}
        </Button>
      </div>
    </form>
  );
}
