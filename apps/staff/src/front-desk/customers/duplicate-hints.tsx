import type { CustomerSearchResult } from '@ge/api-client';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

/** Possible duplicates found at creation time. Informational: it never blocks anything. */
export function DuplicateHints({ duplicates }: { duplicates: CustomerSearchResult[] }) {
  const { t } = useTranslation();
  if (duplicates.length === 0) return null;
  return (
    <section
      role="status"
      aria-label={t('frontDesk.customers.duplicates.title')}
      className="grid gap-2 rounded-lg bg-warn-bg p-3 text-warn-ink"
    >
      <h3 className="text-sm font-extrabold">{t('frontDesk.customers.duplicates.title')}</h3>
      <p className="text-xs">{t('frontDesk.customers.duplicates.intro')}</p>
      <ul className="grid gap-1 text-sm">
        {duplicates.map((d) => (
          <li key={d.id}>
            <Link to="/customers/$customerId" params={{ customerId: d.id }} className="underline">
              {d.displayName}
            </Link>
            {d.primaryPhone ? <span className="ml-2">{d.primaryPhone}</span> : null}
            {d.plates.length > 0 ? <span className="ml-2">{d.plates.join(', ')}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
