import { act, renderHook, waitFor } from '@testing-library/react';

import {
  REFRESH_TOKEN_KEY,
  authReply,
  deferred,
  jsonReply,
  testAuthConfig,
  tokenName,
  userPoolCalls,
  userPoolError,
} from '@test/support/fixtures';

import { useAuth } from './use-auth';

const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();
const EXPIRED = 'Your session has expired. Please sign in again.';
const RENEW = 'InitiateAuth:REFRESH_TOKEN_AUTH';

function renderAuth() {
  return renderHook(() => useAuth(testAuthConfig));
}

/** Renders with a refresh token in this tab and waits until the session is restored. */
async function renderSignedIn() {
  sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
  fetchMock.mockResolvedValueOnce(authReply('access-1', null));
  const view = renderAuth();
  await waitFor(() => {
    expect(view.result.current.status).toBe('signed-in');
  });
  return view;
}

function currentToken(result: { current: ReturnType<typeof useAuth> }): string {
  return result.current.getAccessToken() ?? '';
}

beforeEach(() => {
  sessionStorage.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useAuth', () => {
  it('is signed out without a refresh token, without calling the user pool', () => {
    const { result } = renderAuth();
    expect(result.current).toMatchObject({ status: 'signed-out', session: null, notice: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('restores the session of this tab from its refresh token', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    const reply = deferred<Response>();
    fetchMock.mockReturnValueOnce(reply.promise);

    const { result } = renderAuth();
    expect(result.current.status).toBe('loading');

    reply.resolve(authReply('access-1', null));
    await waitFor(() => {
      expect(result.current.status).toBe('signed-in');
    });
    expect(result.current.session).toMatchObject({ userId: 'user-ann', email: 'ann@example.com' });
    expect(tokenName(result.current.getAccessToken())).toBe('access-1');
    expect(userPoolCalls(fetchMock)).toEqual([RENEW]);
  });

  it('is signed out with a notice when the refresh token is no longer accepted', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockResolvedValueOnce(userPoolError('NotAuthorizedException'));

    const { result } = renderAuth();

    await waitFor(() => {
      expect(result.current).toMatchObject({ status: 'signed-out', notice: EXPIRED });
    });
  });

  it('explains when the user pool cannot be reached and keeps the refresh token', async () => {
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

  it('signs in with email and password', async () => {
    fetchMock.mockResolvedValueOnce(authReply('access-1', 'refresh-1'));
    const { result } = renderAuth();

    await act(() => result.current.signIn('ann@example.com', 'a long password'));

    expect(result.current).toMatchObject({ status: 'signed-in', notice: null });
    expect(tokenName(result.current.getAccessToken())).toBe('access-1');
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-1');
  });

  it('rejects a failed sign-in and stays signed out', async () => {
    fetchMock.mockResolvedValueOnce(userPoolError('NotAuthorizedException'));
    const { result } = renderAuth();

    await act(async () => {
      await expect(result.current.signIn('ann@example.com', 'wrong')).rejects.toThrow(
        'Incorrect email or password.',
      );
    });
    expect(result.current.status).toBe('signed-out');
  });

  it('clears the expired-session notice after signing in again', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockResolvedValueOnce(userPoolError('NotAuthorizedException'));
    const { result } = renderAuth();
    await waitFor(() => {
      expect(result.current.notice).toBe(EXPIRED);
    });

    fetchMock.mockResolvedValueOnce(authReply('access-2', 'refresh-2'));
    await act(() => result.current.signIn('ann@example.com', 'a long password'));

    expect(result.current).toMatchObject({ status: 'signed-in', notice: null });
  });

  it('renews the session a minute before the access token expires', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    const { result } = await renderSignedIn();
    // Built when requested, so the new token is valid for an hour from the renewal.
    fetchMock.mockImplementationOnce(() => Promise.resolve(authReply('access-2', null)));

    // Tokens last 3600 s; the renewal is due at 3540 s.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3_538_000);
    });
    expect(userPoolCalls(fetchMock)).toEqual([RENEW]);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(2_000);
    });
    await waitFor(() => {
      expect(tokenName(result.current.getAccessToken())).toBe('access-2');
    });
    expect(userPoolCalls(fetchMock)).toEqual([RENEW, RENEW]);
  });

  it('renews once for concurrent rejections of the same token', async () => {
    const { result } = await renderSignedIn();
    const rejected = currentToken(result);
    fetchMock.mockResolvedValueOnce(authReply('access-2', null));

    const renewed = await act(() =>
      Promise.all([
        result.current.renewAccessToken(rejected),
        result.current.renewAccessToken(rejected),
      ]),
    );

    expect(renewed.map(tokenName)).toEqual(['access-2', 'access-2']);
    expect(userPoolCalls(fetchMock)).toEqual([RENEW, RENEW]);
  });

  it('does not renew again for a token that was already replaced', async () => {
    const { result } = await renderSignedIn();

    const token = await result.current.renewAccessToken('older');

    expect(tokenName(token)).toBe('access-1');
    expect(userPoolCalls(fetchMock)).toEqual([RENEW]);
  });

  it('signs out with a notice when the renewal after a rejection fails', async () => {
    const { result } = await renderSignedIn();
    fetchMock.mockResolvedValueOnce(userPoolError('NotAuthorizedException'));

    const renewed = await act(() => result.current.renewAccessToken(currentToken(result)));

    expect(renewed).toBeNull();
    expect(result.current).toMatchObject({ status: 'signed-out', notice: EXPIRED });
    expect(result.current.getAccessToken()).toBeNull();
  });

  it('signs out: forgets the tokens and revokes the refresh token', async () => {
    const { result } = await renderSignedIn();
    fetchMock.mockResolvedValue(jsonReply(true, {}));

    act(() => {
      result.current.signOut();
    });

    expect(result.current.status).toBe('signed-out');
    expect(result.current.getAccessToken()).toBeNull();
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
    expect(userPoolCalls(fetchMock)).toEqual([RENEW, 'RevokeToken']);
  });

  it('stays signed out when a renewal finishes after sign-out', async () => {
    const { result } = await renderSignedIn();
    const reply = deferred<Response>();
    fetchMock.mockReturnValueOnce(reply.promise).mockResolvedValue(jsonReply(true, {}));

    let renewal: Promise<string | null> = Promise.resolve(null);
    act(() => {
      renewal = result.current.renewAccessToken(currentToken(result));
      result.current.signOut();
    });
    reply.resolve(authReply('access-2', null));

    await act(async () => {
      await expect(renewal).resolves.toBeNull();
    });
    expect(result.current.status).toBe('signed-out');
    expect(result.current.getAccessToken()).toBeNull();
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
  });
});
