import { DEFAULT_LOCALE, isLocale, SUPPORTED_LOCALES, type Locale } from '@ge/i18n';
import type { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';

export const LANG_COOKIE = 'ge_lang';
const ONE_YEAR_S = 60 * 60 * 24 * 365;

/** Reads the persisted UI locale from the `ge_lang` cookie; falls back to the default. */
export function readLocaleCookie(): Locale {
  const match = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${LANG_COOKIE}=`));
  const value = match ? decodeURIComponent(match.slice(LANG_COOKIE.length + 1)) : '';
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

function persistLocale(locale: Locale): void {
  document.cookie = `${LANG_COOKIE}=${locale}; path=/; max-age=${ONE_YEAR_S}; samesite=lax`;
  document.documentElement.lang = locale;
}

export function LanguageSwitcher({ className }: { className?: string }) {
  const { t, i18n } = useTranslation();
  const current = isLocale(i18n.language) ? i18n.language : DEFAULT_LOCALE;

  const onChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const next = event.target.value;
    if (!isLocale(next)) return;
    persistLocale(next);
    void i18n.changeLanguage(next);
  };

  return (
    <label className={className}>
      <span className="sr-only">{t('language.label')}</span>
      <select
        aria-label={t('language.label')}
        value={current}
        onChange={onChange}
        className="rounded-md border border-line bg-surface px-2 py-1 text-sm font-semibold text-ink"
      >
        {SUPPORTED_LOCALES.map((locale) => (
          <option key={locale} value={locale}>
            {t(`language.${locale}`)}
          </option>
        ))}
      </select>
    </label>
  );
}
