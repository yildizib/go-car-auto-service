import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { createI18n, resources } from '@ge/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Held } from './capture-state.js';
import { ScanField } from './scan-field.js';

const tr = resources.tr.common.frontDesk;
// A plain stand-in, not vi.fn(): vitest 5 fails a test when a spied function returns a rejected promise,
// even though the component under test handles it.
type Impl = (...args: unknown[]) => Promise<unknown>;
const unset: Impl = () => Promise.reject(new Error('unset'));
let scanImpl: Impl = unset;
const scanMock = {
  reset: () => {
    scanImpl = unset;
  },
  resolve: (value: unknown) => {
    scanImpl = () => Promise.resolve(value);
  },
  reject: (error: Error) => {
    scanImpl = () => Promise.reject(error);
  },
};

vi.mock('@ge/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ge/api-client')>()),
  scanIntakePhoto: (...args: unknown[]) => scanImpl(...args),
}));
vi.mock('./downscale.js', () => ({
  downscaleToJpeg: () => Promise.resolve(new Blob([new Uint8Array([1])], { type: 'image/jpeg' })),
}));

function setup(canScan = true) {
  const onChange = vi.fn();
  const onHeld = vi.fn<(held: Held | undefined) => void>();
  const ui = (value: string) => (
    <I18nextProvider i18n={createI18n('tr')}>
      <ScanField
        field="plate"
        label="Plaka"
        value={value}
        onChange={onChange}
        onHeld={onHeld}
        canScan={canScan}
      />
    </I18nextProvider>
  );
  const view = render(ui(''));
  return { onChange, onHeld, view, rerender: (v: string) => view.rerender(ui(v)) };
}
const pick = async (user: ReturnType<typeof userEvent.setup>) =>
  user.upload(
    screen.getByTestId('scan-file-plate'),
    new File([new Uint8Array([9])], 'p.jpg', { type: 'image/jpeg' }),
  );

describe('ScanField', () => {
  beforeEach(() => scanMock.reset());
  afterEach(() => vi.restoreAllMocks());

  it('shows the candidate with Use and Edit and does not fill the field before Use', async () => {
    scanMock.resolve({ available: true, candidate: '34ABC123', confidence: 0.95 });
    const { onChange, onHeld } = setup();
    const user = userEvent.setup();
    await pick(user);
    expect(await screen.findByText('Okunan: 34ABC123')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: tr.scan.use })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: tr.scan.edit })).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    const held = onHeld.mock.calls[0]?.[0];
    expect(held?.candidate).toBe('34ABC123');
    expect(held?.file).toBeInstanceOf(File);
  });

  it('Use fills the field', async () => {
    scanMock.resolve({ available: true, candidate: '34ABC123', confidence: 0.95 });
    const { onChange } = setup();
    const user = userEvent.setup();
    await pick(user);
    await user.click(await screen.findByRole('button', { name: tr.scan.use }));
    expect(onChange).toHaveBeenCalledWith('34ABC123');
  });

  it('labels a low-confidence candidate as uncertain', async () => {
    scanMock.resolve({ available: true, candidate: '34ABC123', confidence: 0.4 });
    setup();
    await pick(userEvent.setup());
    expect(await screen.findByText(tr.scan.uncertain)).toBeInTheDocument();
  });

  it('does not label a confident candidate as uncertain', async () => {
    scanMock.resolve({ available: true, candidate: '34ABC123', confidence: 0.9 });
    setup();
    await pick(userEvent.setup());
    await screen.findByText('Okunan: 34ABC123');
    expect(screen.queryByText(tr.scan.uncertain)).not.toBeInTheDocument();
  });

  it('available false shows the type-it-instead note and keeps the field editable', async () => {
    scanMock.resolve({ available: false, candidate: null, confidence: null });
    const { onChange } = setup();
    const user = userEvent.setup();
    await pick(user);
    expect(await screen.findByText(tr.scan.unavailable)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Plaka'), 'a');
    expect(onChange).toHaveBeenCalledWith('a');
  });

  it('a scan failure keeps manual entry and holds no photo', async () => {
    // A plain thenable: vitest 5 fails a test whose spied function returns a rejected promise.
    scanMock.reject(new Error('network'));
    const { onHeld } = setup();
    await pick(userEvent.setup());
    expect(await screen.findByText(tr.scan.failed)).toBeInTheDocument();
    await waitFor(() => expect(onHeld).toHaveBeenLastCalledWith(undefined));
    expect(screen.getByLabelText('Plaka')).toBeEnabled();
  });

  it('hides the camera button when scanning is not offered', () => {
    setup(false);
    expect(screen.queryByRole('button', { name: tr.scan.button })).not.toBeInTheDocument();
    expect(screen.queryByTestId('scan-file-plate')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Plaka')).toBeInTheDocument();
  });
});
