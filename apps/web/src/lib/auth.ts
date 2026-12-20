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
 * again, which is instant while the Cognito session cookie is still valid. Anything that runs
 * script on this origin could read the tokens, so the site loads no third-party scripts.
 */
import type { AuthConfig } from '@/lib/auth-config';
import { navigateTo } from '@/lib/browser';

export interface Session {
  accessToken: string;
  idToken: string;
  /** Epoch milliseconds after which the access token is no longer accepted. */
  expiresAt: number;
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

export const SESSION_KEY = 'task-platform.session';
const PENDING_KEY = 'task-platform.pending-sign-in';
/** Treat tokens as expired slightly early so a request never races the expiry. */
const EXPIRY_SKEW_MS = 30_000;
const SCOPES = 'openid email profile';

const INVALID_LINK = 'This sign-in link is invalid or has expired. Please sign in again.';
const SIGN_IN_FAILED = 'Sign-in failed. Please try again.';

interface PendingSignIn {
  state: string;
  verifier: string;
}

interface TokenResponse {
  access_token?: unknown;
  id_token?: unknown;
  expires_in?: unknown;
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
 * code and stores the session. Rejects only with AuthError.
 */
export async function completeSignIn(config: AuthConfig): Promise<Session> {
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

  const tokens = await exchangeCode(config, code, pending.verifier);
  const session: Session = {
    accessToken: tokens.accessToken,
    idToken: tokens.idToken,
    expiresAt: Date.now() + tokens.expiresIn * 1000,
    email: emailFromIdToken(tokens.idToken),
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

/** Ends the local session and the Cognito one (otherwise "Sign in" would log straight back in). */
export function signOut(config: AuthConfig): void {
  clearSession();
  const params = new URLSearchParams({
    client_id: config.clientId,
    logout_uri: `${window.location.origin}/`,
  });
  navigateTo(`${config.domain}/logout?${params.toString()}`);
}

/** The stored session, or null when it is missing, malformed or (about to be) expired. */
export function parseSession(raw: string): Session | null {
  try {
    const session = JSON.parse(raw) as Partial<Session>;
    if (
      typeof session.accessToken === 'string' &&
      typeof session.idToken === 'string' &&
      typeof session.expiresAt === 'number' &&
      session.expiresAt - EXPIRY_SKEW_MS > Date.now()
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

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY);
}

async function exchangeCode(
  config: AuthConfig,
  code: string,
  verifier: string,
): Promise<{ accessToken: string; idToken: string; expiresIn: number }> {
  let tokens: TokenResponse;
  try {
    const response = await fetch(`${config.domain}/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: config.clientId,
        code,
        redirect_uri: callbackUrl(),
        code_verifier: verifier,
      }).toString(),
    });
    if (!response.ok) throw new AuthError(SIGN_IN_FAILED);
    tokens = (await response.json()) as TokenResponse;
  } catch (cause) {
    if (cause instanceof AuthError) throw cause;
    // A network failure rejects fetch with TypeError; a non-JSON body rejects json() with
    // SyntaxError. Neither message is meant for users.
    throw new AuthError(
      cause instanceof SyntaxError
        ? SIGN_IN_FAILED
        : 'Cannot reach the sign-in service. Check your connection.',
    );
  }
  const { access_token: accessToken, id_token: idToken, expires_in: expiresIn } = tokens;
  if (
    typeof accessToken !== 'string' ||
    typeof idToken !== 'string' ||
    typeof expiresIn !== 'number'
  ) {
    throw new AuthError(SIGN_IN_FAILED);
  }
  return { accessToken, idToken, expiresIn };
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
 * Display-only: reads the email claim without verifying the signature. The API never trusts
 * this; it verifies the access token itself.
 */
function emailFromIdToken(idToken: string): string | null {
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
