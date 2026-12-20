import { act, renderHook, waitFor } from '@testing-library/react';

import { navigateTo } from '@/lib/browser';

import {
  REFRESH_TOKEN_KEY,
  deferred,
  jsonReply,
  testAuthConfig,
  tokenReply,
} from '@test/support/fixtures';

import { useAuth } from './use-auth';

jest.mock('@/lib/browser');

const navigateMock = jest.mocked(navigateTo);
const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();
const EXPIRED = 'Your session has expired. Please sign in again.';

function renderAuth() {
  return renderHook(() => useAuth(testAuthConfig));
}

/** Renders with a refresh token in this tab and waits until the session is restored. */
async function renderSignedIn() {
  sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
  fetchMock.mockResolvedValueOnce(tokenReply('access-1', 'refresh-2'));
  const view = renderAuth();
  await waitFor(() => {
    expect(view.result.current.status).toBe('signed-in');
  });
  return view;
}

/** Grant types sent to the token endpoint, in order. */
function grants(): string[] {
  return fetchMock.mock.calls
    .filter(([url]) => typeof url === 'string' && url.endsWith('/oauth2/token'))
    .map(([, init]) => {
      const body = typeof init?.body === 'string' ? init.body : '';
      return new URLSearchParams(body).get('grant_type') ?? '';
    });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  navigateMock.mockReset();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useAuth', () => {
  it('is signed out without a refresh token, without calling Cognito', () => {
    const { result } = renderAuth();
    expect(result.current).toMatchObject({ status: 'signed-out', session: null, notice: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('removes tokens that earlier versions kept in localStorage', () => {
    localStorage.setItem('task-platform.session', '{"accessToken":"old"}');
    renderAuth();
    expect(localStorage.getItem('task-platform.session')).toBeNull();
  });

  it('restores the session of this tab from its refresh token', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    const reply = deferred<Response>();
    fetchMock.mockReturnValueOnce(reply.promise);

    const { result } = renderAuth();
    expect(result.current.status).toBe('loading');

    reply.resolve(tokenReply('access-1', 'refresh-2'));
    await waitFor(() => {
      expect(result.current.status).toBe('signed-in');
    });
    expect(result.current.session).toMatchObject({ accessToken: 'access-1', userId: 'user-ann' });
    expect(result.current.getAccessToken()).toBe('access-1');
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-2');
  });

  it('is signed out with a notice when the refresh token is no longer accepted', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockResolvedValueOnce(jsonReply(false, { error: 'invalid_grant' }));

    const { result } = renderAuth();

    await waitFor(() => {
      expect(result.current).toMatchObject({ status: 'signed-out', notice: EXPIRED });
    });
  });

  it('explains when Cognito cannot be reached and keeps the refresh token', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const { result } = renderAuth();

    await waitFor(() => {
      expect(result.current).toMatchObject({
        status: 'signed-out',
        notice: 'Cannot reach the sign-in service. Check your connection.',
      });
    });
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-1');
  });

  it('renews the session a minute before the access token expires', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    const { result } = await renderSignedIn();
    fetchMock.mockResolvedValueOnce(tokenReply('access-2', 'refresh-3'));

    // Tokens last 3600 s; the renewal is due at 3540 s.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3_539_000);
    });
    expect(grants()).toEqual(['refresh_token']);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1_000);
    });
    await waitFor(() => {
      expect(result.current.getAccessToken()).toBe('access-2');
    });
    expect(grants()).toEqual(['refresh_token', 'refresh_token']);
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-3');
  });

  it('renews once for concurrent rejections of the same token', async () => {
    const { result } = await renderSignedIn();
    fetchMock.mockResolvedValueOnce(tokenReply('access-2', 'refresh-3'));

    const renewed = await act(() =>
      Promise.all([
        result.current.renewAccessToken('access-1'),
        result.current.renewAccessToken('access-1'),
      ]),
    );

    expect(renewed).toEqual(['access-2', 'access-2']);
    expect(grants()).toEqual(['refresh_token', 'refresh_token']);
  });

  it('does not renew again for a token that was already replaced', async () => {
    const { result } = await renderSignedIn();

    await expect(result.current.renewAccessToken('older')).resolves.toBe('access-1');
    expect(grants()).toEqual(['refresh_token']);
  });

  it('signs out with a notice when the renewal after a rejection fails', async () => {
    const { result } = await renderSignedIn();
    fetchMock.mockResolvedValueOnce(jsonReply(false, { error: 'invalid_grant' }));

    const renewed = await act(() => result.current.renewAccessToken('access-1'));

    expect(renewed).toBeNull();
    expect(result.current).toMatchObject({ status: 'signed-out', notice: EXPIRED });
    expect(result.current.getAccessToken()).toBeNull();
  });

  it('starts the Cognito flow for the chosen mode', async () => {
    const { result } = renderAuth();

    act(() => {
      result.current.signIn('sign-up');
    });

    // PKCE hashing is asynchronous.
    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledTimes(1);
    });
    expect(new URL(navigateMock.mock.calls[0]?.[0] ?? '').pathname).toBe('/signup');
  });

  it('explains when the browser cannot start sign-in securely', async () => {
    const realCrypto = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true });
    try {
      const { result } = renderAuth();

      act(() => {
        result.current.signIn('sign-in');
      });

      await waitFor(() => {
        expect(result.current.notice).toBe(
          'This browser could not start sign-in securely. Open the site over HTTPS.',
        );
      });
      expect(navigateMock).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: realCrypto, configurable: true });
    }
  });

  it('signs out: forgets the tokens and revokes the refresh token at Cognito', async () => {
    const { result } = await renderSignedIn();
    fetchMock.mockResolvedValue(jsonReply(true, {}));

    act(() => {
      result.current.signOut();
    });

    expect(result.current.status).toBe('signed-out');
    expect(result.current.getAccessToken()).toBeNull();
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe(`${testAuthConfig.domain}/oauth2/revoke`);
    expect(new URL(navigateMock.mock.calls[0]?.[0] ?? '').pathname).toBe('/logout');
  });

  it('stays signed out when a renewal finishes after sign-out', async () => {
    const { result } = await renderSignedIn();
    const reply = deferred<Response>();
    fetchMock.mockReturnValueOnce(reply.promise).mockResolvedValue(jsonReply(true, {}));

    let renewal: Promise<string | null> = Promise.resolve(null);
    act(() => {
      renewal = result.current.renewAccessToken('access-1');
      result.current.signOut();
    });
    reply.resolve(tokenReply('access-2', 'refresh-3'));

    await act(async () => {
      await expect(renewal).resolves.toBeNull();
    });
    expect(result.current.status).toBe('signed-out');
    expect(result.current.getAccessToken()).toBeNull();
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
  });
});
