import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { webcrypto } from 'node:crypto';

import type { BrowserAuthDeps } from '@/hooks/use-auth';
import type { ApiClient } from '@/lib/api-client';
import { type AuthConfig, PENDING_KEY, SESSION_KEY } from '@/lib/auth';

import { AppShell } from './app-shell';

const config: AuthConfig = {
  domain: 'https://tp-auth.auth.eu-north-1.amazoncognito.com',
  clientId: 'client123',
  googleEnabled: false,
};

function fakeClient(overrides: Partial<ApiClient> = {}): jest.Mocked<ApiClient> {
  return {
    getHealth: jest.fn().mockResolvedValue({ status: 'ok', uptime: 1 }),
    listTasks: jest.fn().mockResolvedValue([]),
    createTask: jest.fn(),
    deleteTask: jest.fn(),
    ...overrides,
  } as jest.Mocked<ApiClient>;
}

function setup(
  options: {
    session?: object;
    config?: AuthConfig | null;
    tasks?: ApiClient;
    crypto?: unknown;
  } = {},
) {
  localStorage.clear();
  sessionStorage.clear();
  if (options.session) localStorage.setItem(SESSION_KEY, JSON.stringify(options.session));
  const navigate = jest.fn<void, [string]>();
  const deps: BrowserAuthDeps = {
    // jsdom has no SubtleCrypto; Node's Web Crypto is the same API.
    crypto: (options.crypto ?? webcrypto) as unknown as Crypto,
    localStorage,
    sessionStorage,
    origin: 'https://app.example',
    navigate,
    now: () => 1_000,
  };
  const tasksClient = options.tasks ?? fakeClient();
  const createClient = jest.fn<ApiClient, [() => string | null, () => void]>(() => tasksClient);
  const publicClient = fakeClient();
  render(
    <AppShell
      authConfig={options.config === undefined ? config : options.config}
      publicClient={publicClient}
      createClient={createClient}
      getDeps={() => deps}
    />,
  );
  return { navigate, createClient, publicClient, tasksClient };
}

const session = {
  accessToken: 'tok',
  idToken: 'id',
  expiresAt: 10_000_000,
  email: 'me@example.com',
};

describe('AppShell', () => {
  it('shows the API health without signing in', async () => {
    setup();
    expect(screen.getByText('Checking API…')).toBeInTheDocument();
    expect(await screen.findByText('API online')).toBeInTheDocument();
  });

  it('marks the API as unreachable when the health check fails', async () => {
    localStorage.clear();
    render(
      <AppShell
        authConfig={config}
        publicClient={fakeClient({ getHealth: jest.fn().mockRejectedValue(new Error('down')) })}
      />,
    );
    expect(await screen.findByText('API unreachable')).toBeInTheDocument();
  });

  it('explains when sign-in is not configured', () => {
    setup({ config: null });
    expect(screen.getByRole('alert')).toHaveTextContent('Sign-in is not configured');
  });

  it('asks a signed-out visitor to sign in or create an account', async () => {
    const { tasksClient } = setup();
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).not.toBeInTheDocument();
    expect(tasksClient.listTasks).not.toHaveBeenCalled();
  });

  it('offers Google when it is enabled', async () => {
    setup({ config: { ...config, googleEnabled: true } });
    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeInTheDocument();
  });

  it.each([
    ['Sign in', '/oauth2/authorize'],
    ['Create account', '/signup'],
  ])('%s redirects to the Cognito %s page with PKCE', async (button, path) => {
    const { navigate } = setup();
    await userEvent.click(await screen.findByRole('button', { name: button }));

    await waitFor(() => expect(navigate).toHaveBeenCalled());
    const url = new URL(navigate.mock.calls[0]?.[0] ?? '');
    expect(url.pathname).toBe(path);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe('https://app.example/auth/callback/');
    expect(sessionStorage.getItem(PENDING_KEY)).toContain(url.searchParams.get('state'));
  });

  it("shows the signed-in user's tasks with an authenticated client", async () => {
    const { createClient, tasksClient } = setup({ session });
    expect(await screen.findByText('me@example.com')).toBeInTheDocument();
    expect(await screen.findByText('No tasks yet')).toBeInTheDocument();
    expect(tasksClient.listTasks).toHaveBeenCalled();
    const getToken = createClient.mock.lastCall?.[0];
    expect(getToken?.()).toBe('tok');
  });

  it('signs out locally and at Cognito', async () => {
    const { navigate } = setup({ session });
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));

    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(navigate).toHaveBeenCalledWith(
      `${config.domain}/logout?client_id=client123&logout_uri=https%3A%2F%2Fapp.example%2F`,
    );
  });

  it('returns to the sign-in screen when the API rejects the session', async () => {
    const { createClient } = setup({ session });
    await screen.findByText('me@example.com');

    const onUnauthorized = createClient.mock.lastCall?.[1];
    act(() => onUnauthorized?.());

    expect(await screen.findByText(/Your session has expired/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it('explains when the browser cannot start a secure sign-in', async () => {
    const { navigate } = setup({ crypto: { getRandomValues: () => new Uint8Array(32) } });
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText(/could not start sign-in/i)).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
  });
});
