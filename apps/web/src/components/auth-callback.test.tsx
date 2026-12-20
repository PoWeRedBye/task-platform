import { render, screen, waitFor } from '@testing-library/react';

import type { AuthConfig, CompleteSignInDeps } from '@/lib/auth';
import { PENDING_KEY, SESSION_KEY } from '@/lib/auth';

import { AuthCallback } from './auth-callback';

const config: AuthConfig = {
  domain: 'https://tp-auth.auth.eu-north-1.amazoncognito.com',
  clientId: 'client123',
  googleEnabled: false,
};

function deps(fetchImpl: CompleteSignInDeps['fetch']): () => CompleteSignInDeps {
  return () => ({
    fetch: fetchImpl,
    sessionStorage,
    localStorage,
    origin: 'https://app.example',
    now: () => 0,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('AuthCallback', () => {
  it('completes the sign-in and returns to the task list', async () => {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ state: 's1', verifier: 'v' }));
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ access_token: 'a', id_token: 'x.e30.y', expires_in: 3600 }),
    });
    const redirect = jest.fn();

    render(
      <AuthCallback
        config={config}
        search={() => new URLSearchParams({ code: 'c', state: 's1' })}
        deps={deps(fetchImpl)}
        redirect={redirect}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Signing you in');
    await waitFor(() => expect(redirect).toHaveBeenCalledWith('/'));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(SESSION_KEY)).not.toBeNull();
  });

  it('shows the error and a way back when the callback is invalid', async () => {
    render(
      <AuthCallback
        config={config}
        search={() => new URLSearchParams({ code: 'c', state: 'unknown' })}
        deps={deps(jest.fn())}
        redirect={jest.fn()}
      />,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('invalid or has expired');
    expect(screen.getByRole('link', { name: 'Back to tasks' })).toHaveAttribute('href', '/');
  });

  it('reports a missing configuration', async () => {
    render(<AuthCallback config={null} redirect={jest.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in is not configured');
  });
});
