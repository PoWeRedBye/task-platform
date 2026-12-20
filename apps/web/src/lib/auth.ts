/**
 * Sign-in with the Cognito managed login pages: OAuth 2.0 authorization code flow with PKCE
 * for a public client (a static site cannot keep a secret), plus refresh-token renewal.
 *
 * 1. startSignIn: create a PKCE verifier + random state, keep them in sessionStorage, redirect
 *    to Cognito (sign-in page, sign-up page or straight to Google).
 * 2. Cognito redirects back to /auth/callback/?code&state; completeSignIn checks the state
 *    (CSRF), exchanges the code at /oauth2/token with the verifier and keeps the refresh token.
 * 3. renewSession trades the refresh token for new tokens. The app client rotates refresh tokens:
 *    each one works once, and the new one replaces it.
 *
 * Where tokens live: access and ID tokens only in memory (useAuth), never in storage. The refresh
 * token is in sessionStorage: it survives a reload of this tab, not the tab itself. Script running
 * on this origin could still read it, which is why the CSP allows no inline or third-party
 * scripts. Moving tokens into HttpOnly cookies needs a server on the site's own domain (see the
 * README, "Known technical debt").
 */
import type { AuthConfig } from '@/lib/auth-config';
import { navigateTo } from '@/lib/browser';

export interface Session {
  accessToken: string;
  /** Epoch milliseconds after which the access token is no longer accepted. */
  expiresAt: number;
  /** Cognito `sub` of the signed-in user. */
  userId: string;
  email: string | null;
}

export type SignInMode = 'sign-in' | 'sign-up' | 'google';

/** Sign-in failure with a message that is safe to show to users. */
export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

const PENDING_KEY = 'task-platform.pending-sign-in';
const REFRESH_TOKEN_KEY = 'task-platform.refresh-token';
/** Sessions stored by earlier versions of the app, with tokens in localStorage. */
const LEGACY_SESSION_KEY = 'task-platform.session';
const SCOPES = 'openid email profile';

const INVALID_LINK = 'This sign-in link is invalid or has expired. Please sign in again.';
const SIGN_IN_FAILED = 'Sign-in failed. Please try again.';
const UNREACHABLE = 'Cannot reach the sign-in service. Check your connection.';

interface PendingSignIn {
  state: string;
  verifier: string;
}

interface TokenResponse {
  access_token?: unknown;
  id_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  error?: unknown;
}

interface Tokens {
  session: Session;
  refreshToken: string | null;
}

/** Saves a PKCE verifier and state for this tab and opens the Cognito page for `mode`. */
export async function startSignIn(config: AuthConfig, mode: SignInMode): Promise<void> {
  const { verifier, challenge } = await createPkcePair();
  const state = randomString(16);
  const pending: PendingSignIn = { state, verifier };
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: callbackUrl(),
    scope: SCOPES,
    state,
    code_challenge_method: 'S256',
    code_challenge: challenge,
  });
  if (mode === 'google') params.set('identity_provider', 'Google');
  // /signup opens the managed login page on its registration form; same parameters.
  const path = mode === 'sign-up' ? '/signup' : '/oauth2/authorize';
  navigateTo(`${config.domain}${path}?${params.toString()}`);
}

/**
 * Handles the redirect back from Cognito (the current URL): validates the state, exchanges the
 * code and keeps the refresh token for this tab. Rejects only with AuthError.
 */
export async function completeSignIn(config: AuthConfig): Promise<void> {
  const search = new URLSearchParams(window.location.search);
  const pending = parsePending(sessionStorage.getItem(PENDING_KEY));
  sessionStorage.removeItem(PENDING_KEY);

  // Checked first: a redirect this tab did not start (possible CSRF or a crafted link) is never
  // processed, so its parameters, including error_description, are never shown.
  if (!pending || pending.state !== search.get('state')) throw new AuthError(INVALID_LINK);

  const error = search.get('error');
  if (error) {
    throw new AuthError(error === 'access_denied' ? 'Sign-in was cancelled.' : SIGN_IN_FAILED);
  }
  const code = search.get('code');
  if (!code) throw new AuthError(INVALID_LINK);

  const tokens = await requestTokens(config, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: callbackUrl(),
    code_verifier: pending.verifier,
  });
  if (!tokens?.refreshToken) throw new AuthError(SIGN_IN_FAILED);
  sessionStorage.setItem(REFRESH_TOKEN_KEY, tokens.refreshToken);
}

/** Whether this tab holds a refresh token, i.e. a session that can be restored. */
export function hasRefreshToken(): boolean {
  return sessionStorage.getItem(REFRESH_TOKEN_KEY) !== null;
}

/**
 * Trades the stored refresh token for a new session and stores the rotated refresh token.
 * Resolves to null when there is no refresh token or Cognito no longer accepts it (expired,
 * revoked or already used); the token is then removed. Rejects with AuthError when Cognito
 * cannot be reached, keeping the token so a later attempt can succeed.
 */
export async function renewSession(config: AuthConfig): Promise<Session | null> {
  const refreshToken = sessionStorage.getItem(REFRESH_TOKEN_KEY);
  if (!refreshToken) return null;
  const tokens = await requestTokens(config, {
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
  // Signed out meanwhile (the token is gone): do not store a session again.
  if (sessionStorage.getItem(REFRESH_TOKEN_KEY) !== refreshToken) return null;
  if (!tokens) {
    sessionStorage.removeItem(REFRESH_TOKEN_KEY);
    return null;
  }
  // With rotation Cognito returns a new refresh token; without it the old one stays valid.
  sessionStorage.setItem(REFRESH_TOKEN_KEY, tokens.refreshToken ?? refreshToken);
  return tokens.session;
}

/** Removes tokens that earlier versions of the app kept in localStorage. */
export function removeLegacySession(): void {
  localStorage.removeItem(LEGACY_SESSION_KEY);
}

/**
 * Revokes the refresh token (and every token issued from it), forgets it, and ends the Cognito
 * session too (otherwise "Sign in" would log straight back in).
 */
export function signOut(config: AuthConfig): void {
  const refreshToken = sessionStorage.getItem(REFRESH_TOKEN_KEY);
  sessionStorage.removeItem(REFRESH_TOKEN_KEY);
  if (refreshToken) {
    // keepalive: the request completes even though the page navigates away right after.
    fetch(`${config.domain}/oauth2/revoke`, {
      method: 'POST',
      keepalive: true,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refreshToken, client_id: config.clientId }).toString(),
    }).catch(() => undefined);
  }
  const params = new URLSearchParams({
    client_id: config.clientId,
    logout_uri: `${window.location.origin}/`,
  });
  navigateTo(`${config.domain}/logout?${params.toString()}`);
}

/**
 * POSTs to the token endpoint. Resolves to null when Cognito rejects the grant (`invalid_grant`:
 * a used, expired or revoked code or refresh token); rejects with AuthError on anything else.
 */
async function requestTokens(
  config: AuthConfig,
  grant: Record<string, string>,
): Promise<Tokens | null> {
  let response: Response;
  let body: TokenResponse;
  try {
    response = await fetch(`${config.domain}/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...grant, client_id: config.clientId }).toString(),
    });
    body = (await response.json()) as TokenResponse;
  } catch (cause) {
    // A network failure rejects fetch with TypeError; a non-JSON body rejects json() with
    // SyntaxError. Neither message is meant for users.
    throw new AuthError(cause instanceof SyntaxError ? SIGN_IN_FAILED : UNREACHABLE);
  }
  if (!response.ok) {
    if (body.error === 'invalid_grant') return null;
    throw new AuthError(SIGN_IN_FAILED);
  }
  const { access_token: accessToken, id_token: idToken, expires_in: expiresIn } = body;
  const claims = typeof idToken === 'string' ? readClaims(idToken) : null;
  if (typeof accessToken !== 'string' || typeof expiresIn !== 'number' || !claims) {
    throw new AuthError(SIGN_IN_FAILED);
  }
  return {
    session: {
      accessToken,
      expiresAt: Date.now() + expiresIn * 1000,
      userId: claims.sub,
      email: claims.email,
    },
    refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : null,
  };
}

/**
 * Redirect URI registered in the Cognito app client for this origin. Trailing slash because the
 * static export uses `trailingSlash: true` (a redirect from /auth/callback would be one hop more).
 */
function callbackUrl(): string {
  return `${window.location.origin}/auth/callback/`;
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function randomString(byteLength: number): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

/** PKCE (RFC 7636, S256): 43-char verifier from 32 random bytes and its SHA-256 challenge. */
async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = randomString(32);
  // The verifier is base64url, i.e. ASCII, so char codes are its UTF-8 bytes.
  const data = Uint8Array.from(verifier, (char) => char.charCodeAt(0));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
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

/**
 * Display and keying only: reads claims without verifying the signature. The API never trusts
 * this; it verifies the access token itself.
 */
function readClaims(idToken: string): { sub: string; email: string | null } | null {
  const payload = idToken.split('.')[1];
  if (!payload) return null;
  try {
    const binary = atob(payload.replaceAll('-', '+').replaceAll('_', '/'));
    const json = new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
    const claims = JSON.parse(json) as { sub?: unknown; email?: unknown };
    if (typeof claims.sub !== 'string') return null;
    return { sub: claims.sub, email: typeof claims.email === 'string' ? claims.email : null };
  } catch {
    return null;
  }
}
