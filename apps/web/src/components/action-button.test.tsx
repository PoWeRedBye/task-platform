import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ApiError } from '@/lib/api-client';

import { deferred } from '@test/support/fixtures';

import { ActionButton } from './action-button';

function renderButton(onAction: () => Promise<unknown>, variant?: 'primary' | 'danger') {
  render(
    <ActionButton
      label="Remove"
      pendingLabel="Removing…"
      ariaLabel="Remove bob"
      variant={variant}
      onAction={onAction}
      failureMessage="Could not remove."
    />,
  );
  return screen.getByRole('button', { name: 'Remove bob' });
}

describe('ActionButton', () => {
  it('shows the pending label, stays disabled after success and sends once', async () => {
    const pending = deferred();
    const onAction = jest.fn(() => pending.promise);
    const button = renderButton(onAction);

    act(() => {
      for (let click = 0; click < 5; click += 1) button.click();
    });

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Removing…');
    await act(async () => {
      pending.resolve();
      await pending.promise;
    });
    expect(button).toBeDisabled();
  });

  it.each([
    ['the server message', new ApiError('Member not found', 404), 'Member not found'],
    ['the fallback for anything else', new Error('boom'), 'Could not remove.'],
  ])('shows %s on failure and can be clicked again', async (_case, cause, message) => {
    const onAction = jest.fn().mockRejectedValue(cause);
    const button = renderButton(onAction, 'danger');
    expect(button).toHaveClass('button--danger');

    await userEvent.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(button).toBeEnabled();
    expect(button).toHaveTextContent('Remove');
    await userEvent.click(button);
    expect(onAction).toHaveBeenCalledTimes(2);
  });

  it('uses the plain button style for primary actions', () => {
    expect(renderButton(jest.fn(), 'primary')).toHaveClass('button');
    expect(screen.getByRole('button')).not.toHaveClass('button--secondary');
  });
});
