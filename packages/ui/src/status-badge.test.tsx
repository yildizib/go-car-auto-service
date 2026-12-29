import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge } from './status-badge.js';

describe('StatusBadge', () => {
  it('renders its label with the tone as a data attribute', () => {
    render(<StatusBadge tone="err">X</StatusBadge>);
    expect(screen.getByText('X')).toHaveAttribute('data-tone', 'err');
  });
});
