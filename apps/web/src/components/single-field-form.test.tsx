import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SingleFieldForm } from './single-field-form';

function renderForm(onSubmit: (value: string) => Promise<unknown>) {
  render(
    <SingleFieldForm
      label="Code"
      placeholder="ABC"
      submitLabel="Send"
      pendingLabel="Sending…"
      type="email"
      maxLength={5}
      check={(raw) =>
        raw === 'bad' ? { ok: false, error: 'Bad code' } : { ok: true, value: raw.toUpperCase() }
      }
      onSubmit={onSubmit}
      failureMessage="Could not send."
    />,
  );
}

describe('SingleFieldForm', () => {
  it('sends the checked value and passes the input attributes through', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    renderForm(onSubmit);
    const input = screen.getByLabelText('Code');

    expect(input).toHaveAttribute('type', 'email');
    expect(input).toHaveAttribute('maxlength', '5');
    expect(input).toHaveAttribute('placeholder', 'ABC');
    await userEvent.type(input, 'abc');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(onSubmit).toHaveBeenCalledWith('ABC');
  });

  it('shows the check error without sending', async () => {
    const onSubmit = jest.fn();
    renderForm(onSubmit);

    await userEvent.type(screen.getByLabelText('Code'), 'bad');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Bad code');
  });

  it('shows the fallback message for an unexpected failure', async () => {
    renderForm(jest.fn().mockRejectedValue(new Error('boom')));

    await userEvent.type(screen.getByLabelText('Code'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not send.');
  });
});
