import { resources } from '@ge/i18n';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../testing/test-utils.js';
import { UpdateToast } from './update-toast.js';

const tr = resources.tr.common;

describe('UpdateToast', () => {
  it('announces the new version and reloads on click', async () => {
    const onReload = vi.fn();
    renderWithProviders(<UpdateToast onReload={onReload} />);
    expect(screen.getByRole('status')).toHaveTextContent(tr.update.available);
    await userEvent.click(screen.getByRole('button', { name: tr.update.reload }));
    expect(onReload).toHaveBeenCalledOnce();
  });
});
