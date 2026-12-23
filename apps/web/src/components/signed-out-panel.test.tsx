import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AuthError } from '@/lib/auth';

import { jsonReply } from '@test/support/fixtures';
import { renderWithQuery } from '@test/support/query';

import { SignedOutPanel } from './signed-out-panel';

const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
});

async function signUp() {
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await userEvent.type(screen.getByLabelText('Email'), 'ann@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'a long password');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
}

describe('SignedOutPanel', () => {
  it('starts with the sign-in form', () => {
    renderWithQuery(<SignedOutPanel notice={null} onSignIn={jest.fn()} />);

    expect(screen.getByRole('form', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows why the user was signed out', () => {
    renderWithQuery(<SignedOutPanel notice="Your session has expired." onSignIn={jest.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('Your session has expired.');
  });

  it('walks through sign-up and confirmation back to sign-in', async () => {
    fetchMock.mockResolvedValue(jsonReply(true, {}));
    renderWithQuery(<SignedOutPanel notice="Your session has expired." onSignIn={jest.fn()} />);

    await signUp();
    expect(await screen.findByRole('form', { name: 'Confirm account' })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Confirmation code'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByRole('form', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Your account is confirmed. Sign in to continue.',
    );
  });

  it('asks for the code when an unconfirmed account signs in, and can go back', async () => {
    const onSignIn = jest
      .fn()
      .mockRejectedValue(new AuthError('Confirm your email address first.', 'not-confirmed'));
    renderWithQuery(<SignedOutPanel notice={null} onSignIn={onSignIn} />);

    await userEvent.type(screen.getByLabelText('Email'), 'ann@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'a long password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('form', { name: 'Confirm account' })).toHaveTextContent(
      'ann@example.com',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(screen.getByRole('form', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('goes from account creation back to sign-in', async () => {
    renderWithQuery(<SignedOutPanel notice={null} onSignIn={jest.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await userEvent.click(screen.getByRole('button', { name: 'I have an account' }));

    expect(screen.getByRole('form', { name: 'Sign in' })).toBeInTheDocument();
  });
});
