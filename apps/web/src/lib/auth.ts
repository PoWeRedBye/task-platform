/**
 * Sign-in with the Cognito managed login pages: OAuth 2.0 authorization code flow with PKCE
 * for a public client (a static site cannot keep a secret).
 *
 * 1. startSignIn: create a PKCE verifier + random state, keep them in sessionStorage, redirect
 *    to Cognito (sign-in page, sign-up page or straight to Google).
 * 2. Cognito redirects back to /auth/callback/?code&state; completeSignIn checks the state
 *    (CSRF), exchanges the code at /oauth2/token with the verifier and stores the session.
 *
 * The session (access + ID token, 60 min) lives in localStorage so it survives reloads and new
 * tabs. Refresh tokens are not stored: when the session expires the user goes through Cognito
 * again, which is instant while the Cognito session cookie is still valid. XSS exposure of the
 * stored tokens is limited by the strict CSP (no third-party scripts).
 */

export interface AuthConfig {
  /** Managed login base URL, e.g. https://task-platform-prod-auth.auth.eu-north-1.amazoncognito.com */
  domain: string;
  clientId: string;
  googleEnabled: boolean;
}

export interface Session {
  accessToken: string;
  idToken: string;
  /** Epoch milliseconds after which the access token is no longer accepted. */
  expiresAt: number;
  email: string | null;
}

export type SignInMode = 'sign-in' | 'sign-up' | 'google';

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

export const SESSION_KEY = 'task-platform.session';
export const PENDING_KEY = 'task-platform.pending-sign-in';
/** Treat tokens as expired slightly early so a request never races the expiry. */
const EXPIRY_SKEW_MS = 30_000;
const SCOPES = 'openid email profile';

/**
 * Reads the build-time configuration. Next.js inlines NEXT_PUBLIC_* only for literal
 * `process.env.NAME` accesses, hence the explicit reads. Null when sign-in is not configured.
 */
export function readAuthConfig(
  env: Record<string, string | undefined> = {
    NEXT_PUBLIC_COGNITO_DOMAIN: process.env.NEXT_PUBLIC_COGNITO_DOMAIN,
    NEXT_PUBLIC_COGNITO_CLIENT_ID: process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID,
    NEXT_PUBLIC_COGNITO_GOOGLE_ENABLED: process.env.NEXT_PUBLIC_COGNITO_GOOGLE_ENABLED,
  },
): AuthConfig | null {
  const domain = env.NEXT_PUBLIC_COGNITO_DOMAIN?.trim();
  const clientId = env.NEXT_PUBLIC_COGNITO_CLIENT_ID?.trim();
  if (!domain || !clientId) return null;
  return {
    domain: domain.endsWith('/') ? domain.slice(0, -1) : domain,
    clientId,
    googleEnabled: env.NEXT_PUBLIC_COGNITO_GOOGLE_ENABLED === 'true',
  };
}

export function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function randomString(cryptoImpl: Crypto, byteLength: number): string {
  return base64Url(cryptoImpl.getRandomValues(new Uint8Array(byteLength)));
}

/** PKCE (RFC 7636, S256): 43-char verifier from 32 random bytes and its SHA-256 challenge. */
export async function createPkcePair(
  cryptoImpl: Crypto = globalThis.crypto,
): Promise<{ verifier: string; challenge: string }> {
  const verifier = randomString(cryptoImpl, 32);
  // The verifier is base64url, i.e. ASCII, so char codes are its UTF-8 bytes.
  const data = Uint8Array.from(verifier, (char) => char.charCodeAt(0));
  const digest = await cryptoImpl.subtle.digest('SHA-256', data);
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

export function buildAuthorizeUrl(
  config: AuthConfig,
  options: { redirectUri: string; challenge: string; state: string; mode: SignInMode },
): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: options.redirectUri,
    scope: SCOPES,
    state: options.state,
    code_challenge_method: 'S256',
    code_challenge: options.challenge,
  });
  if (options.mode === 'google') params.set('identity_provider', 'Google');
  // /signup opens the managed login page on its registration form; same parameters.
  const path = options.mode === 'sign-up' ? '/signup' : '/oauth2/authorize';
  return `${config.domain}${path}?${params.toString()}`;
}

export function buildLogoutUrl(config: AuthConfig, logoutUri: string): string {
  const params = new URLSearchParams({ client_id: config.clientId, logout_uri: logoutUri });
  return `${config.domain}/logout?${params.toString()}`;
}

/**
 * Redirect URI registered in the Cognito app client for this origin. Trailing slash because the
 * static export uses `trailingSlash: true` (a redirect from /auth/callback would be one hop more).
 */
export function callbackUrl(origin: string): string {
  return `${origin}/auth/callback/`;
}

interface PendingSignIn {
  state: string;
  verifier: string;
}

export interface StartSignInDeps {
  crypto: Crypto;
  sessionStorage: Storage;
  origin: string;
  navigate: (url: string) => void;
}

export async function startSignIn(
  config: AuthConfig,
  mode: SignInMode,
  deps: StartSignInDeps,
): Promise<void> {
  const { verifier, challenge } = await createPkcePair(deps.crypto);
  const state = randomString(deps.crypto, 16);
  const pending: PendingSignIn = { state, verifier };
  deps.sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  deps.navigate(
    buildAuthorizeUrl(config, { redirectUri: callbackUrl(deps.origin), challenge, state, mode }),
  );
}

export interface CompleteSignInDeps {
  fetch: typeof fetch;
  sessionStorage: Storage;
  localStorage: Storage;
  origin: string;
  now: () => number;
}

interface TokenResponse {
  access_token?: unknown;
  id_token?: unknown;
  expires_in?: unknown;
}

/** Handles the redirect back from Cognito: validates state, exchanges the code, stores the session. */
export async function completeSignIn(
  config: AuthConfig,
  search: URLSearchParams,
  deps: CompleteSignInDeps,
): Promise<Session> {
  const pendingRaw = deps.sessionStorage.getItem(PENDING_KEY);
  deps.sessionStorage.removeItem(PENDING_KEY);

  const error = search.get('error');
  if (error) throw new AuthError(search.get('error_description') ?? 'Sign-in was cancelled.');

  const code = search.get('code');
  const pending = parsePending(pendingRaw);
  if (!code || !pending || pending.state !== search.get('state')) {
    // Missing or foreign state: not a sign-in this tab started (possible CSRF), never exchange it.
    throw new AuthError('This sign-in link is invalid or has expired. Please sign in again.');
  }

  let response: Response;
  try {
    response = await deps.fetch(`${config.domain}/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: config.clientId,
        code,
        redirect_uri: callbackUrl(deps.origin),
        code_verifier: pending.verifier,
      }).toString(),
    });
  } catch {
    throw new AuthError('Cannot reach the sign-in service. Check your connection.');
  }
  if (!response.ok) throw new AuthError('Sign-in failed. Please try again.');

  const tokens = (await response.json()) as TokenResponse;
  if (
    typeof tokens.access_token !== 'string' ||
    typeof tokens.id_token !== 'string' ||
    typeof tokens.expires_in !== 'number'
  ) {
    throw new AuthError('Sign-in failed. Please try again.');
  }

  const session: Session = {
    accessToken: tokens.access_token,
    idToken: tokens.id_token,
    expiresAt: deps.now() + tokens.expires_in * 1000,
    email: emailFromIdToken(tokens.id_token),
  };
  deps.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

function parsePending(raw: string | null): PendingSignIn | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PendingSignIn>;
    return typeof value.state === 'string' && typeof value.verifier === 'string'
      ? { state: value.state, verifier: value.verifier }
      : null;
  } catch {
    return null;
  }
}

/** Reads the stored session; drops it when it is malformed or (about to be) expired. */
export function loadSession(storage: Storage, now: number): Session | null {
  const raw = storage.getItem(SESSION_KEY);
  if (!raw) return null;
  const session = parseSession(raw, now);
  if (!session) storage.removeItem(SESSION_KEY);
  return session;
}

/** Pure part of loadSession: null when the value is malformed or (about to be) expired. */
export function parseSession(raw: string, now: number): Session | null {
  try {
    const session = JSON.parse(raw) as Partial<Session>;
    if (
      typeof session.accessToken === 'string' &&
      typeof session.idToken === 'string' &&
      typeof session.expiresAt === 'number' &&
      session.expiresAt - EXPIRY_SKEW_MS > now
    ) {
      return {
        accessToken: session.accessToken,
        idToken: session.idToken,
        expiresAt: session.expiresAt,
        email: typeof session.email === 'string' ? session.email : null,
      };
    }
  } catch {
    // fall through: corrupted entry
  }
  return null;
}

export function clearSession(storage: Storage): void {
  storage.removeItem(SESSION_KEY);
}

/**
 * Display-only: reads the email claim without verifying the signature. The API never trusts
 * this; it verifies the access token itself.
 */
export function emailFromIdToken(idToken: string): string | null {
  const payload = idToken.split('.')[1];
  if (!payload) return null;
  try {
    const binary = atob(payload.replaceAll('-', '+').replaceAll('_', '/'));
    const json = new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
    const claims = JSON.parse(json) as { email?: unknown };
    return typeof claims.email === 'string' ? claims.email : null;
  } catch {
    return null;
  }
}
