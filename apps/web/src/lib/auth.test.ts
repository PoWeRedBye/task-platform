/**
 * @jest-environment node
 */
import { webcrypto } from 'node:crypto';

import {
  type AuthConfig,
  type CompleteSignInDeps,
  PENDING_KEY,
  SESSION_KEY,
  base64Url,
  buildAuthorizeUrl,
  buildLogoutUrl,
  callbackUrl,
  clearSession,
  completeSignIn,
  createPkcePair,
  emailFromIdToken,
  loadSession,
  readAuthConfig,
  startSignIn,
} from './auth';

const crypto = webcrypto as unknown as Crypto;
const config: AuthConfig = {
  domain: 'https://tp-auth.auth.eu-north-1.amazoncognito.com',
  clientId: 'client123',
  googleEnabled: false,
};

class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  clear() {
    this.items.clear();
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
}

function idToken(claims: Record<string, unknown>): string {
  const encode = (value: unknown) => base64Url(new TextEncoder().encode(JSON.stringify(value)));
  return `${encode({ alg: 'RS256' })}.${encode(claims)}.signature`;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('readAuthConfig', () => {
  it('returns null until both domain and client id are set', () => {
    expect(readAuthConfig({})).toBeNull();
    expect(readAuthConfig({ NEXT_PUBLIC_COGNITO_DOMAIN: 'https://x' })).toBeNull();
  });

  it('trims a trailing slash and reads the Google flag', () => {
    expect(
      readAuthConfig({
        NEXT_PUBLIC_COGNITO_DOMAIN: ' https://tp.auth.eu-north-1.amazoncognito.com/ ',
        NEXT_PUBLIC_COGNITO_CLIENT_ID: 'abc',
        NEXT_PUBLIC_COGNITO_GOOGLE_ENABLED: 'true',
      }),
    ).toEqual({
      domain: 'https://tp.auth.eu-north-1.amazoncognito.com',
      clientId: 'abc',
      googleEnabled: true,
    });
  });
});

describe('PKCE', () => {
  it('creates a 43-character verifier and its S256 challenge', async () => {
    const { verifier, challenge } = await createPkcePair(crypto);
    expect(verifier).toMatch(/^[\w-]{43}$/);
    const expected = base64Url(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
    );
    expect(challenge).toBe(expected);
  });
});

describe('authorize and logout URLs', () => {
  const options = { redirectUri: callbackUrl('https://app.example'), challenge: 'ch', state: 'st' };

  it('builds a code + PKCE authorize URL', () => {
    const url = new URL(buildAuthorizeUrl(config, { ...options, mode: 'sign-in' }));
    expect(url.origin + url.pathname).toBe(`${config.domain}/oauth2/authorize`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'client123',
      redirect_uri: 'https://app.example/auth/callback/',
      scope: 'openid email profile',
      state: 'st',
      code_challenge_method: 'S256',
      code_challenge: 'ch',
    });
  });

  it('opens the registration form for sign-up', () => {
    expect(new URL(buildAuthorizeUrl(config, { ...options, mode: 'sign-up' })).pathname).toBe(
      '/signup',
    );
  });

  it('goes straight to Google for the Google mode', () => {
    const url = new URL(buildAuthorizeUrl(config, { ...options, mode: 'google' }));
    expect(url.searchParams.get('identity_provider')).toBe('Google');
  });

  it('builds the logout URL', () => {
    const url = new URL(buildLogoutUrl(config, 'https://app.example/'));
    expect(url.pathname).toBe('/logout');
    expect(url.searchParams.get('logout_uri')).toBe('https://app.example/');
    expect(url.searchParams.get('client_id')).toBe('client123');
  });
});

describe('sign-in round trip', () => {
  async function begin() {
    const sessionStorage = new MemoryStorage();
    const navigate = jest.fn<void, [string]>();
    await startSignIn(config, 'sign-in', {
      crypto,
      sessionStorage,
      origin: 'https://app.example',
      navigate,
    });
    const url = new URL(navigate.mock.calls[0]?.[0] ?? '');
    const state = url.searchParams.get('state') ?? '';
    return { sessionStorage, state };
  }

  function deps(
    sessionStorage: Storage,
    fetchImpl: CompleteSignInDeps['fetch'],
  ): CompleteSignInDeps & { localStorage: MemoryStorage } {
    return {
      fetch: fetchImpl,
      sessionStorage,
      localStorage: new MemoryStorage(),
      origin: 'https://app.example',
      now: () => 1_000_000,
    };
  }

  it('exchanges the code with the PKCE verifier and stores the session', async () => {
    const { sessionStorage, state } = await begin();
    const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? '{}') as {
      verifier: string;
    };
    const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>().mockResolvedValue(
      jsonResponse(200, {
        access_token: 'access',
        id_token: idToken({ email: 'me@example.com' }),
        expires_in: 3600,
        token_type: 'Bearer',
      }),
    );
    const d = deps(sessionStorage, fetchMock);

    const session = await completeSignIn(config, new URLSearchParams({ code: 'c0de', state }), d);

    expect(session).toMatchObject({
      accessToken: 'access',
      email: 'me@example.com',
      expiresAt: 1_000_000 + 3_600_000,
    });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`${config.domain}/oauth2/token`);
    expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({
      grant_type: 'authorization_code',
      client_id: 'client123',
      code: 'c0de',
      redirect_uri: 'https://app.example/auth/callback/',
      code_verifier: pending.verifier,
    });
    expect(d.localStorage.getItem(SESSION_KEY)).not.toBeNull();
    expect(sessionStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it('refuses a state it did not issue (CSRF) without calling Cognito', async () => {
    const { sessionStorage } = await begin();
    const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();
    await expect(
      completeSignIn(
        config,
        new URLSearchParams({ code: 'c', state: 'forged' }),
        deps(sessionStorage, fetchMock),
      ),
    ).rejects.toThrow('invalid or has expired');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a callback when no sign-in was started', async () => {
    const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();
    await expect(
      completeSignIn(
        config,
        new URLSearchParams({ code: 'c', state: 's' }),
        deps(new MemoryStorage(), fetchMock),
      ),
    ).rejects.toThrow('invalid or has expired');
  });

  it('shows the error Cognito reports', async () => {
    const { sessionStorage } = await begin();
    await expect(
      completeSignIn(
        config,
        new URLSearchParams({ error: 'access_denied', error_description: 'User cancelled' }),
        deps(sessionStorage, jest.fn()),
      ),
    ).rejects.toThrow('User cancelled');
  });

  it.each([
    [
      'a rejected code',
      () => Promise.resolve(jsonResponse(400, { error: 'invalid_grant' })),
      'Sign-in failed',
    ],
    [
      'a malformed token response',
      () => Promise.resolve(jsonResponse(200, { access_token: 1 })),
      'Sign-in failed',
    ],
    ['a network failure', () => Promise.reject(new TypeError('offline')), 'Cannot reach'],
  ])('fails cleanly on %s', async (_label, respond, message) => {
    const { sessionStorage, state } = await begin();
    await expect(
      completeSignIn(
        config,
        new URLSearchParams({ code: 'c', state }),
        deps(sessionStorage, jest.fn(respond)),
      ),
    ).rejects.toThrow(message);
  });
});

describe('stored session', () => {
  const valid = { accessToken: 'a', idToken: 'i', expiresAt: 10_000_000, email: 'me@example.com' };

  it('loads a valid session', () => {
    const storage = new MemoryStorage();
    storage.setItem(SESSION_KEY, JSON.stringify(valid));
    expect(loadSession(storage, 1_000)).toEqual(valid);
  });

  it.each([
    ['expired', JSON.stringify(valid), 10_000_000],
    ['about to expire', JSON.stringify(valid), 10_000_000 - 1_000],
    ['corrupted', '{not json', 0],
    ['incomplete', JSON.stringify({ accessToken: 'a' }), 0],
  ])('drops an %s session', (_label, raw, now) => {
    const storage = new MemoryStorage();
    storage.setItem(SESSION_KEY, raw);
    expect(loadSession(storage, now)).toBeNull();
    expect(storage.getItem(SESSION_KEY)).toBeNull();
  });

  it('returns null when nothing is stored and clears on sign-out', () => {
    const storage = new MemoryStorage();
    expect(loadSession(storage, 0)).toBeNull();
    storage.setItem(SESSION_KEY, JSON.stringify(valid));
    clearSession(storage);
    expect(storage.getItem(SESSION_KEY)).toBeNull();
  });
});

describe('emailFromIdToken', () => {
  it('reads the email claim', () => {
    expect(emailFromIdToken(idToken({ email: 'üser@example.com' }))).toBe('üser@example.com');
  });

  it.each(['', 'onlyheader', 'a.!!!.c', idToken({ sub: 'x' })])('returns null for %j', (token) => {
    expect(emailFromIdToken(token)).toBeNull();
  });
});
