import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TextField } from './text-field.js';

describe('TextField', () => {
  it('labels the input and shows no error by default', () => {
    render(<TextField label="Login" name="loginName" />);
    expect(screen.getByLabelText('Login')).toBeValid();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the error under the field and marks the input invalid', () => {
    render(<TextField label="Login" name="loginName" error="Required" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Required');
    const input = screen.getByLabelText('Login');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Required');
  });
});
