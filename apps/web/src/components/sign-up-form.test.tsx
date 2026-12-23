import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { deferred, jsonReply, userPoolCalls, userPoolError } from '@test/support/fixtures';
import { renderWithQuery } from '@test/support/query';

import { SignUpForm } from './sign-up-form';

const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();
const saved = { ...process.env };

function renderForm() {
  const onSignedUp = jest.fn();
  const onSignIn = jest.fn();
  renderWithQuery(<SignUpForm onSignedUp={onSignedUp} onSignIn={onSignIn} />);
  return { onSignedUp, onSignIn };
}

async function fillAndSubmit(password = 'a long password') {
  await userEvent.type(screen.getByLabelText('Email'), ' ann@example.com ');
  await userEvent.type(screen.getByLabelText('Password'), password);
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
}

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
});

afterEach(() => {
  process.env = { ...saved };
});

describe('SignUpForm', () => {
  it('creates the account and continues with the confirmation for its email', async () => {
    fetchMock.mockResolvedValue(jsonReply(true, { UserConfirmed: false }));
    const { onSignedUp } = renderForm();

    await fillAndSubmit();

    expect(onSignedUp).toHaveBeenCalledWith('ann@example.com');
    expect(userPoolCalls(fetchMock)).toEqual(['SignUp']);
  });

  it('asks for a longer password before calling the user pool', async () => {
    const { onSignedUp } = renderForm();

    await fillAndSubmit('short');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Use at least 12 characters for the password.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onSignedUp).not.toHaveBeenCalled();
  });

  it('shows why the account could not be created', async () => {
    fetchMock.mockResolvedValue(userPoolError('UsernameExistsException'));
    const { onSignedUp } = renderForm();

    await fillAndSubmit();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'An account with this email already exists. Sign in instead.',
    );
    expect(onSignedUp).not.toHaveBeenCalled();
  });

  it('disables the button while the account is created', async () => {
    const reply = deferred<Response>();
    fetchMock.mockReturnValue(reply.promise);
    renderForm();

    await fillAndSubmit();

    expect(screen.getByRole('button', { name: 'Creating account…' })).toBeDisabled();
    reply.resolve(jsonReply(true, {}));
    await screen.findByRole('button', { name: 'Create account' });
  });

  it('explains when sign-up is not configured', async () => {
    Reflect.deleteProperty(process.env, 'NEXT_PUBLIC_COGNITO_ENDPOINT');
    renderForm();

    await fillAndSubmit();

    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-up is not configured.');
  });

  it('goes back to sign-in', async () => {
    const { onSignIn } = renderForm();

    await userEvent.click(screen.getByRole('button', { name: 'I have an account' }));

    expect(onSignIn).toHaveBeenCalledTimes(1);
  });
});
