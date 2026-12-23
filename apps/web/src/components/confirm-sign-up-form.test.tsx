import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { deferred, jsonReply, userPoolCalls, userPoolError } from '@test/support/fixtures';
import { renderWithQuery } from '@test/support/query';

import { ConfirmSignUpForm } from './confirm-sign-up-form';

const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();
const saved = { ...process.env };

function renderForm() {
  const onConfirmed = jest.fn();
  const onSignIn = jest.fn();
  renderWithQuery(
    <ConfirmSignUpForm email="ann@example.com" onConfirmed={onConfirmed} onSignIn={onSignIn} />,
  );
  return { onConfirmed, onSignIn };
}

async function submitCode(code = ' 123456 ') {
  await userEvent.type(screen.getByLabelText('Confirmation code'), code);
  await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
}

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
});

afterEach(() => {
  process.env = { ...saved };
});

describe('ConfirmSignUpForm', () => {
  it('says where the code was sent and how to find it locally', () => {
    renderForm();
    expect(screen.getByRole('form', { name: 'Confirm account' })).toHaveTextContent(
      'Enter the code sent to ann@example.com.',
    );
    expect(screen.getByText('make auth-codes')).toBeInTheDocument();
  });

  it('confirms the account with the trimmed code', async () => {
    fetchMock.mockResolvedValue(jsonReply(true, {}));
    const { onConfirmed } = renderForm();

    await submitCode();

    expect(onConfirmed).toHaveBeenCalledTimes(1);
    expect(userPoolCalls(fetchMock)).toEqual(['ConfirmSignUp']);
    const sentBody = fetchMock.mock.calls[0]?.[1]?.body;
    const body = JSON.parse(typeof sentBody === 'string' ? sentBody : '{}') as Record<
      string,
      unknown
    >;
    expect(body).toMatchObject({ Username: 'ann@example.com', ConfirmationCode: '123456' });
  });

  it('shows a wrong code and stays on the form', async () => {
    fetchMock.mockResolvedValue(userPoolError('CodeMismatchException'));
    const { onConfirmed } = renderForm();

    await submitCode();

    expect(await screen.findByRole('alert')).toHaveTextContent('This code is not correct.');
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('disables the button while confirming', async () => {
    const reply = deferred<Response>();
    fetchMock.mockReturnValue(reply.promise);
    renderForm();

    await submitCode();

    expect(screen.getByRole('button', { name: 'Confirming…' })).toBeDisabled();
    reply.resolve(jsonReply(true, {}));
    await screen.findByRole('button', { name: 'Confirm' });
  });

  it('explains when sign-up is not configured', async () => {
    Reflect.deleteProperty(process.env, 'NEXT_PUBLIC_COGNITO_CLIENT_ID');
    renderForm();

    await submitCode();

    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-up is not configured.');
  });

  it('goes back to sign-in', async () => {
    const { onSignIn } = renderForm();

    await userEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));

    expect(onSignIn).toHaveBeenCalledTimes(1);
  });
});
