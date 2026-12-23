import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AuthError } from '@/lib/auth';

import { deferred } from '@test/support/fixtures';
import { renderWithQuery } from '@test/support/query';

import { SignInForm } from './sign-in-form';

function renderForm(onSignIn: (email: string, password: string) => Promise<void>) {
  const onNeedsConfirmation = jest.fn();
  const onCreateAccount = jest.fn();
  renderWithQuery(
    <SignInForm
      onSignIn={onSignIn}
      onNeedsConfirmation={onNeedsConfirmation}
      onCreateAccount={onCreateAccount}
    />,
  );
  return { onNeedsConfirmation, onCreateAccount };
}

async function fillAndSubmit(email = ' ann@example.com ', password = 'a long password') {
  await userEvent.type(screen.getByLabelText('Email'), email);
  await userEvent.type(screen.getByLabelText('Password'), password);
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('SignInForm', () => {
  it('signs in with the trimmed email and the password', async () => {
    const onSignIn = jest.fn().mockResolvedValue(undefined);
    renderForm(onSignIn);

    await fillAndSubmit();

    expect(onSignIn).toHaveBeenCalledWith('ann@example.com', 'a long password');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('disables the form while signing in and sends one request for repeated submits', async () => {
    const reply = deferred();
    const onSignIn = jest.fn().mockReturnValue(reply.promise);
    renderForm(onSignIn);

    await fillAndSubmit();
    const button = screen.getByRole('button', { name: 'Signing in…' });
    expect(button).toBeDisabled();
    expect(screen.getByLabelText('Password')).toBeDisabled();
    await userEvent.click(button);

    reply.resolve();
    await screen.findByRole('button', { name: 'Sign in' });
    expect(onSignIn).toHaveBeenCalledTimes(1);
  });

  it('shows why sign-in failed', async () => {
    renderForm(jest.fn().mockRejectedValue(new AuthError('Incorrect email or password.')));

    await fillAndSubmit();

    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password.');
  });

  it('continues with the confirmation code for an unconfirmed account', async () => {
    const { onNeedsConfirmation } = renderForm(
      jest
        .fn()
        .mockRejectedValue(new AuthError('Confirm your email address first.', 'not-confirmed')),
    );

    await fillAndSubmit();

    expect(onNeedsConfirmation).toHaveBeenCalledWith('ann@example.com');
  });

  it('switches to account creation', async () => {
    const { onCreateAccount } = renderForm(jest.fn());

    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(onCreateAccount).toHaveBeenCalledTimes(1);
  });
});
