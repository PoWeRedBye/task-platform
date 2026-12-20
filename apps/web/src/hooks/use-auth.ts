'use client';

import { useCallback, useState, useSyncExternalStore } from 'react';

import {
  type AuthConfig,
  SESSION_KEY,
  type Session,
  type SignInMode,
  buildLogoutUrl,
  clearSession,
  parseSession,
  startSignIn,
} from '@/lib/auth';

export interface BrowserAuthDeps {
  crypto: Crypto;
  localStorage: Storage;
  sessionStorage: Storage;
  origin: string;
  navigate: (url: string) => void;
  now: () => number;
}

export function browserAuthDeps(): BrowserAuthDeps {
  return {
    crypto: window.crypto,
    localStorage: window.localStorage,
    sessionStorage: window.sessionStorage,
    origin: window.location.origin,
    navigate: (url) => {
      window.location.assign(url);
    },
    now: () => Date.now(),
  };
}

export type AuthStatus = 'loading' | 'signed-out' | 'signed-in';

export interface UseAuthResult {
  status: AuthStatus;
  session: Session | null;
  /** Why the user was signed out, e.g. an expired session. */
  notice: string | null;
  signIn: (mode: SignInMode) => void;
  signOut: () => void;
  /** Drops a session the API rejected, without leaving the page. */
  expire: () => void;
}

// The stored session is external state: subscribing (instead of copying it into React state in
// an effect) keeps tabs in sync through `storage` events and renders "loading" during prerender.
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

function notifySessionChanged(): void {
  for (const listener of listeners) listener();
}

/** Server snapshot: storage does not exist while the static page is prerendered. */
const NOT_IN_BROWSER = undefined;

export function useAuth(
  config: AuthConfig,
  getDeps: () => BrowserAuthDeps = browserAuthDeps,
): UseAuthResult {
  const [notice, setNotice] = useState<string | null>(null);
  const raw = useSyncExternalStore<string | null | undefined>(
    subscribe,
    () => getDeps().localStorage.getItem(SESSION_KEY),
    () => NOT_IN_BROWSER,
  );
  const session = raw ? parseSession(raw, getDeps().now()) : null;
  let status: AuthStatus = session ? 'signed-in' : 'signed-out';
  if (raw === NOT_IN_BROWSER) status = 'loading';

  const signIn = useCallback(
    (mode: SignInMode) => {
      // Fails only without Web Crypto (e.g. a non-HTTPS origin other than localhost).
      startSignIn(config, mode, getDeps()).catch(() => {
        setNotice('This browser could not start sign-in securely. Open the site over HTTPS.');
      });
    },
    [config, getDeps],
  );

  const signOut = useCallback(() => {
    const deps = getDeps();
    clearSession(deps.localStorage);
    notifySessionChanged();
    // Also ends the Cognito session, otherwise "Sign in" would log straight back in.
    deps.navigate(buildLogoutUrl(config, `${deps.origin}/`));
  }, [config, getDeps]);

  const expire = useCallback(() => {
    clearSession(getDeps().localStorage);
    setNotice('Your session has expired. Please sign in again.');
    notifySessionChanged();
  }, [getDeps]);

  return { status, session, notice, signIn, signOut, expire };
}
