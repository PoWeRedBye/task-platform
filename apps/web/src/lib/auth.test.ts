import { webcrypto } from 'node:crypto';

import {
  changeSessionInAnotherTab,
  jsonReply,
  makeIdToken,
  makeSession,
  storeSession,
  testAuthConfig,
} from '@test/support/fixtures';

import type { SignInMode } from './auth';
import {
  AuthError,
  SESSION_KEY,
  clearSession,
  completeSignIn,
  parseSession,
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

describe('completeSignIn', () => {
  async function beginAndReturn(extra: Record<string, string> = { code: 'code-1' }): Promise<void> {
    const state = (await begin()).searchParams.get('state') ?? '';
    returnFromCognito({ state, ...extra });
  }

  it('exchanges the code with the verifier and stores the session', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await beginAndReturn();
    const verifier = (
      JSON.parse(sessionStorage.getItem('task-platform.pending-sign-in') ?? '{}') as {
        verifier: string;
      }
    ).verifier;
    const idToken = makeIdToken({ email: 'ïñés@example.com' });
    fetchMock.mockResolvedValue(
      jsonReply(true, { access_token: 'access-1', id_token: idToken, expires_in: 3600 }),
    );

    const session = await completeSignIn(testAuthConfig);

    expect(session).toEqual({
      accessToken: 'access-1',
      idToken,
      expiresAt: 1_000_000 + 3_600_000,
      email: 'ïñés@example.com',
    });
    expect(JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null')).toEqual(session);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`${testAuthConfig.domain}/oauth2/token`);
    expect(init?.method).toBe('POST');
    expect(
      Object.fromEntries(new URLSearchParams(typeof init?.body === 'string' ? init.body : '')),
    ).toEqual({
      grant_type: 'authorization_code',
      client_id: 'client123',
      code: 'code-1',
      redirect_uri: 'http://localhost/auth/callback/',
      code_verifier: verifier,
    });
    jest.restoreAllMocks();
  });

  it('can be used only once (the pending sign-in is consumed)', async () => {
    await beginAndReturn();
    fetchMock.mockResolvedValue(
      jsonReply(true, { access_token: 'a', id_token: 'x.e30.y', expires_in: 60 }),
    );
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
  ])('shows a safe message when %s', async (_case, reply, message) => {
    await beginAndReturn();
    fetchMock.mockImplementation(reply);
    await expect(signInError()).resolves.toEqual(new AuthError(message));
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it.each([
    ['has no email claim', makeIdToken({ sub: 'u1' })],
    ['has no payload', 'header-only'],
    ['has a payload that is not JSON', 'x.bm90LWpzb24.y'],
  ])('stores the session without an email when the ID token %s', async (_case, idToken) => {
    await beginAndReturn();
    fetchMock.mockResolvedValue(
      jsonReply(true, { access_token: 'a', id_token: idToken, expires_in: 60 }),
    );
    await expect(completeSignIn(testAuthConfig)).resolves.toMatchObject({ email: null });
  });
});

describe('signOut', () => {
  it('clears the session and ends the Cognito session', () => {
    storeSession(makeSession());

    signOut(testAuthConfig);

    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    const url = new URL(navigateMock.mock.calls[0]?.[0] ?? '');
    expect(`${url.origin}${url.pathname}`).toBe(`${testAuthConfig.domain}/logout`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'client123',
      logout_uri: 'http://localhost/',
    });
  });
});

describe('parseSession', () => {
  it('returns a valid session', () => {
    const session = makeSession();
    expect(parseSession(JSON.stringify(session))).toEqual(session);
  });

  it('treats a session that expires within 30 seconds as expired', () => {
    expect(
      parseSession(JSON.stringify(makeSession({ expiresAt: Date.now() + 29_000 }))),
    ).toBeNull();
    expect(
      parseSession(JSON.stringify(makeSession({ expiresAt: Date.now() + 60_000 }))),
    ).not.toBeNull();
  });

  it.each([
    ['malformed JSON', '{oops'],
    ['missing tokens', JSON.stringify({ expiresAt: Date.now() + 3_600_000 })],
    ['a non-numeric expiry', JSON.stringify({ ...makeSession(), expiresAt: 'later' })],
  ])('returns null for %s', (_case, raw) => {
    expect(parseSession(raw)).toBeNull();
  });

  it('drops a non-string email', () => {
    expect(parseSession(JSON.stringify({ ...makeSession(), email: 42 }))).toMatchObject({
      email: null,
    });
  });
});

describe('clearSession', () => {
  it('removes the stored session', () => {
    changeSessionInAnotherTab(makeSession());
    clearSession();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });
});
