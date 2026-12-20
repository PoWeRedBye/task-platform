import { webcrypto } from 'node:crypto';

import { REFRESH_TOKEN_KEY, jsonReply, testAuthConfig, tokenReply } from '@test/support/fixtures';

import type { SignInMode } from './auth';
import {
  AuthError,
  completeSignIn,
  hasRefreshToken,
  removeLegacySession,
  renewSession,
  signOut,
  startSignIn,
} from './auth';
import { navigateTo } from './browser';

jest.mock('./browser');

const navigateMock = jest.mocked(navigateTo);
const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();
const INVALID_LINK = 'This sign-in link is invalid or has expired. Please sign in again.';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  navigateMock.mockReset();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
  window.history.replaceState(null, '', '/');
});

/** Starts a sign-in and returns the Cognito URL it navigated to. */
async function begin(mode: SignInMode = 'sign-in'): Promise<URL> {
  await startSignIn(testAuthConfig, mode);
  const target = navigateMock.mock.calls.at(-1)?.[0];
  if (!target) throw new Error('startSignIn did not navigate');
  return new URL(target);
}

/** Simulates Cognito redirecting back to the callback page. */
function returnFromCognito(params: Record<string, string>): void {
  window.history.replaceState(
    null,
    '',
    `/auth/callback/?${new URLSearchParams(params).toString()}`,
  );
}

async function signInError(): Promise<unknown> {
  return completeSignIn(testAuthConfig).catch((cause: unknown) => cause);
}

describe('startSignIn', () => {
  it('redirects to the authorize endpoint with PKCE S256 and a fresh state', async () => {
    const url = await begin();

    expect(`${url.origin}${url.pathname}`).toBe(`${testAuthConfig.domain}/oauth2/authorize`);
    const { state, code_challenge: challenge, ...fixed } = Object.fromEntries(url.searchParams);
    expect(fixed).toEqual({
      response_type: 'code',
      client_id: 'client123',
      redirect_uri: 'http://localhost/auth/callback/',
      scope: 'openid email profile',
      code_challenge_method: 'S256',
    });
    // base64url of 16 random bytes and of a SHA-256 digest
    expect(state).toMatch(/^[\w-]{22}$/);
    expect(challenge).toMatch(/^[\w-]{43}$/);
  });

  it('sends the SHA-256 of the verifier it keeps for the callback', async () => {
    const url = await begin();
    const pending = JSON.parse(sessionStorage.getItem('task-platform.pending-sign-in') ?? '{}') as {
      state: string;
      verifier: string;
    };

    const digest = await webcrypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(pending.verifier),
    );
    expect(url.searchParams.get('code_challenge')).toBe(Buffer.from(digest).toString('base64url'));
    expect(url.searchParams.get('state')).toBe(pending.state);
    expect(pending.verifier).toHaveLength(43);
  });

  it('opens the registration form for sign-up', async () => {
    const url = await begin('sign-up');
    expect(url.pathname).toBe('/signup');
    expect(url.searchParams.has('identity_provider')).toBe(false);
  });

  it('goes straight to Google for the google mode', async () => {
    const url = await begin('google');
    expect(url.pathname).toBe('/oauth2/authorize');
    expect(url.searchParams.get('identity_provider')).toBe('Google');
  });

  it('uses a different state for every attempt', async () => {
    const first = (await begin()).searchParams.get('state');
    const second = (await begin()).searchParams.get('state');
    expect(first).not.toBe(second);
  });
});

function sentForm(call = 0): Record<string, string> {
  const body = fetchMock.mock.calls[call]?.[1]?.body;
  return Object.fromEntries(new URLSearchParams(typeof body === 'string' ? body : ''));
}

describe('completeSignIn', () => {
  async function beginAndReturn(extra: Record<string, string> = { code: 'code-1' }): Promise<void> {
    const state = (await begin()).searchParams.get('state') ?? '';
    returnFromCognito({ state, ...extra });
  }

  it('exchanges the code with the verifier and keeps only the refresh token', async () => {
    await beginAndReturn();
    const verifier = (
      JSON.parse(sessionStorage.getItem('task-platform.pending-sign-in') ?? '{}') as {
        verifier: string;
      }
    ).verifier;
    fetchMock.mockResolvedValue(tokenReply('access-1', 'refresh-1'));

    await completeSignIn(testAuthConfig);

    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-1');
    // Access and ID tokens are never written to storage.
    for (const storage of [localStorage, sessionStorage]) {
      const values = Array.from({ length: storage.length }, (_, i) =>
        storage.getItem(storage.key(i) ?? ''),
      );
      expect(values.join()).not.toContain('access-1');
    }
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`${testAuthConfig.domain}/oauth2/token`);
    expect(init?.method).toBe('POST');
    expect(sentForm()).toEqual({
      grant_type: 'authorization_code',
      client_id: 'client123',
      code: 'code-1',
      redirect_uri: 'http://localhost/auth/callback/',
      code_verifier: verifier,
    });
  });

  it('can be used only once (the pending sign-in is consumed)', async () => {
    await beginAndReturn();
    fetchMock.mockResolvedValue(tokenReply('a', 'r'));
    await completeSignIn(testAuthConfig);

    await expect(signInError()).resolves.toEqual(new AuthError(INVALID_LINK));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects a redirect this tab did not start, without showing its text', async () => {
    await begin();
    returnFromCognito({
      state: 'forged',
      error: 'server_error',
      error_description: 'Your account is locked, call +1 555 0100',
    });

    const error = await signInError();
    expect(error).toEqual(new AuthError(INVALID_LINK));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a redirect when no sign-in was started', async () => {
    returnFromCognito({ state: 's', code: 'c' });
    await expect(signInError()).resolves.toEqual(new AuthError(INVALID_LINK));
  });

  it('rejects a corrupted pending entry', async () => {
    sessionStorage.setItem('task-platform.pending-sign-in', '{not json');
    returnFromCognito({ state: 's', code: 'c' });
    await expect(signInError()).resolves.toEqual(new AuthError(INVALID_LINK));
  });

  it.each([
    ['access_denied', 'Sign-in was cancelled.'],
    ['server_error', 'Sign-in failed. Please try again.'],
  ])('maps error=%s to a fixed message, ignoring error_description', async (code, message) => {
    await beginAndReturn({ error: code, error_description: 'attacker text' });
    await expect(signInError()).resolves.toEqual(new AuthError(message));
  });

  it('rejects a redirect without a code', async () => {
    await beginAndReturn({});
    await expect(signInError()).resolves.toEqual(new AuthError(INVALID_LINK));
  });

  it.each([
    [
      'the token endpoint is unreachable',
      () => Promise.reject(new TypeError('Failed to fetch')),
      'Cannot reach the sign-in service. Check your connection.',
    ],
    [
      'the token endpoint refuses the code',
      () => Promise.resolve(jsonReply(false, { error: 'invalid_grant' })),
      'Sign-in failed. Please try again.',
    ],
    [
      'the token endpoint fails',
      () => Promise.resolve(jsonReply(false, { error: 'server_error' })),
      'Sign-in failed. Please try again.',
    ],
    [
      'the reply is not JSON',
      () =>
        Promise.resolve({
          ok: true,
          json: () => Promise.reject(new SyntaxError('Unexpected token <')),
        } as Response),
      'Sign-in failed. Please try again.',
    ],
    [
      'tokens are missing',
      () => Promise.resolve(jsonReply(true, { access_token: 'a' })),
      'Sign-in failed. Please try again.',
    ],
    [
      'no refresh token is returned',
      () => Promise.resolve(tokenReply('a', null)),
      'Sign-in failed. Please try again.',
    ],
    [
      'the ID token has no subject',
      () => Promise.resolve(tokenReply('a', 'r', { email: 'ann@example.com' })),
      'Sign-in failed. Please try again.',
    ],
  ])('shows a safe message when %s', async (_case, reply, message) => {
    await beginAndReturn();
    fetchMock.mockImplementation(reply);
    await expect(signInError()).resolves.toEqual(new AuthError(message));
    expect(hasRefreshToken()).toBe(false);
  });
});

describe('renewSession', () => {
  it('resolves to null without a refresh token, without calling Cognito', async () => {
    await expect(renewSession(testAuthConfig)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('trades the refresh token for a session and keeps the rotated one', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockResolvedValue(tokenReply('access-2', 'refresh-2'));

    const session = await renewSession(testAuthConfig);

    expect(session).toEqual({
      accessToken: 'access-2',
      expiresAt: 1_000_000 + 3_600_000,
      userId: 'user-ann',
      email: 'ann@example.com',
    });
    expect(sentForm()).toEqual({
      grant_type: 'refresh_token',
      refresh_token: 'refresh-1',
      client_id: 'client123',
    });
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-2');
    jest.restoreAllMocks();
  });

  it('stores nothing when the user signed out while the renewal was in flight', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockImplementationOnce(() => {
      sessionStorage.removeItem(REFRESH_TOKEN_KEY);
      return Promise.resolve(tokenReply('access-2', 'refresh-2'));
    });

    await expect(renewSession(testAuthConfig)).resolves.toBeNull();
    expect(hasRefreshToken()).toBe(false);
  });

  it('keeps the refresh token when Cognito does not rotate it', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockResolvedValue(tokenReply('access-2', null));
    await renewSession(testAuthConfig);
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-1');
  });

  it('forgets a refresh token that Cognito no longer accepts', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockResolvedValue(jsonReply(false, { error: 'invalid_grant' }));

    await expect(renewSession(testAuthConfig)).resolves.toBeNull();
    expect(hasRefreshToken()).toBe(false);
  });

  it('keeps the refresh token when Cognito cannot be reached', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(renewSession(testAuthConfig)).rejects.toEqual(
      new AuthError('Cannot reach the sign-in service. Check your connection.'),
    );
    expect(hasRefreshToken()).toBe(true);
  });

  it.each([
    ['has no email claim', { sub: 'u1' }],
    ['has a non-string email', { sub: 'u1', email: 42 }],
  ])('returns no email when the ID token %s', async (_case, claims) => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockResolvedValue(tokenReply('a', 'r', claims));
    await expect(renewSession(testAuthConfig)).resolves.toMatchObject({ email: null });
  });

  it.each([
    ['has no payload', 'header-only'],
    ['has a payload that is not JSON', 'x.bm90LWpzb24.y'],
  ])('fails when the ID token %s', async (_case, idToken) => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockResolvedValue(
      jsonReply(true, { access_token: 'a', id_token: idToken, expires_in: 60 }),
    );
    await expect(renewSession(testAuthConfig)).rejects.toEqual(
      new AuthError('Sign-in failed. Please try again.'),
    );
  });
});

describe('signOut', () => {
  it('revokes and forgets the refresh token, then ends the Cognito session', () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockResolvedValue(jsonReply(true, {}));

    signOut(testAuthConfig);

    expect(hasRefreshToken()).toBe(false);
    const [revokeUrl, init] = fetchMock.mock.calls[0] ?? [];
    expect(revokeUrl).toBe(`${testAuthConfig.domain}/oauth2/revoke`);
    expect(init?.keepalive).toBe(true);
    expect(sentForm()).toEqual({ token: 'refresh-1', client_id: 'client123' });
    const url = new URL(navigateMock.mock.calls[0]?.[0] ?? '');
    expect(`${url.origin}${url.pathname}`).toBe(`${testAuthConfig.domain}/logout`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'client123',
      logout_uri: 'http://localhost/',
    });
  });

  it('still signs out when the revocation request fails', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    signOut(testAuthConfig);
    await Promise.resolve();

    expect(navigateMock).toHaveBeenCalledTimes(1);
  });

  it('skips revocation without a refresh token', () => {
    signOut(testAuthConfig);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(navigateMock).toHaveBeenCalledTimes(1);
  });
});

describe('removeLegacySession', () => {
  it('removes tokens stored in localStorage by earlier versions', () => {
    localStorage.setItem('task-platform.session', '{"accessToken":"old"}');
    removeLegacySession();
    expect(localStorage.getItem('task-platform.session')).toBeNull();
  });
});
