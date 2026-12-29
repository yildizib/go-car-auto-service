import { resources } from '@ge/i18n';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LANG_COOKIE, LanguageSwitcher, readLocaleCookie } from './language-switcher.js';
import { renderWithProviders } from '../testing/test-utils.js';

const tr = resources.tr.common;

function clearCookie() {
  document.cookie = `${LANG_COOKIE}=; path=/; max-age=0`;
}

describe('LanguageSwitcher', () => {
  afterEach(() => {
    clearCookie();
    vi.restoreAllMocks();
  });

  it('offers TR, EN and ES with TR selected by default', () => {
    renderWithProviders(<LanguageSwitcher />);
    const select = screen.getByRole('combobox', { name: tr.language.label });
    expect(select).toHaveValue('tr');
    expect(screen.getAllByRole('option').map((o) => o.getAttribute('value'))).toEqual([
      'tr',
      'en',
      'es',
    ]);
  });

  it('switches the UI language and persists it in the ge_lang cookie, not localStorage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    renderWithProviders(<LanguageSwitcher />);
    await userEvent.selectOptions(screen.getByRole('combobox'), 'en');

    expect(
      await screen.findByRole('combobox', { name: resources.en.common.language.label }),
    ).toHaveValue('en');
    expect(document.cookie).toContain(`${LANG_COOKIE}=en`);
    expect(document.documentElement.lang).toBe('en');
    expect(setItem).not.toHaveBeenCalled();
  });
});

describe('readLocaleCookie', () => {
  afterEach(clearCookie);

  it('returns the stored supported locale', () => {
    document.cookie = `${LANG_COOKIE}=es; path=/`;
    expect(readLocaleCookie()).toBe('es');
  });

  it('falls back to tr for missing or unsupported values', () => {
    expect(readLocaleCookie()).toBe('tr');
    document.cookie = `${LANG_COOKIE}=de; path=/`;
    expect(readLocaleCookie()).toBe('tr');
  });
});
