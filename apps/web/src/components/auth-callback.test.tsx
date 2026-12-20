import { render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';

import { SESSION_KEY, startSignIn } from '@/lib/auth';
import { navigateTo, replaceLocation } from '@/lib/browser';

import { jsonReply, testAuthConfig } from '@test/support/fixtures';

import { AuthCallback } from './auth-callback';

jest.mock('@/lib/browser');

const replaceMock = jest.mocked(replaceLocation);
const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();
const savedEnv = { ...process.env };

/** Starts a sign-in in this tab and lands on the callback page as Cognito would redirect. */
async function returnFromCognito(params: Record<string, string>): Promise<void> {
  await startSignIn(testAuthConfig, 'sign-in');
  const state = new URL(jest.mocked(navigateTo).mock.calls.at(-1)?.[0] ?? '').searchParams.get(
    'state',
  );
  const query = new URLSearchParams({ state: state ?? '', ...params });
  window.history.replaceState(null, '', `/auth/callback/?${query.toString()}`);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  replaceMock.mockReset();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
});

afterEach(() => {
  process.env = { ...savedEnv };
});

describe('AuthCallback', () => {
  it('completes the sign-in once, even under StrictMode, and returns to the task list', async () => {
    await returnFromCognito({ code: 'code-1' });
    fetchMock.mockResolvedValue(
      jsonReply(true, { access_token: 'a', id_token: 'x.e30.y', expires_in: 3600 }),
    );

    render(
      <StrictMode>
        <AuthCallback />
      </StrictMode>,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Signing you in…');
    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/');
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(SESSION_KEY)).not.toBeNull();
  });

  it('shows the sign-in error and a way back', async () => {
    await returnFromCognito({ error: 'access_denied' });

    render(<AuthCallback />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in was cancelled.');
    expect(screen.getByRole('link', { name: 'Back to tasks' })).toHaveAttribute('href', '/');
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('never shows text taken from a forged redirect', async () => {
    window.history.replaceState(
      null,
      '',
      '/auth/callback/?error=x&error_description=Call%20support%20at%20%2B1%20555&state=forged',
    );

    render(<AuthCallback />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This sign-in link is invalid or has expired.');
    expect(alert).not.toHaveTextContent('Call support');
  });

  it('explains a build without sign-in configuration', () => {
    delete process.env.NEXT_PUBLIC_COGNITO_DOMAIN;
    render(<AuthCallback />);

    expect(screen.getByRole('alert')).toHaveTextContent('Sign-in is not configured.');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
