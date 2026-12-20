'use client';

import { useCallback, useState, useSyncExternalStore } from 'react';

import type { Session, SignInMode } from '@/lib/auth';
import { SESSION_KEY, clearSession, parseSession, signOut, startSignIn } from '@/lib/auth';
import type { AuthConfig } from '@/lib/auth-config';

type AuthStatus = 'loading' | 'signed-out' | 'signed-in';

interface UseAuthResult {
  status: AuthStatus;
  session: Session | null;
  /** Why the user is signed out, e.g. an expired session. */
  notice: string | null;
  signIn: (mode: SignInMode) => void;
  signOut: () => void;
  /** Drops the session the API rejected (if it is still the current one), without leaving the page. */
  expire: (rejectedToken: string) => void;
}

const SESSION_EXPIRED = 'Your session has expired. Please sign in again.';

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

function readStoredSession(): string | null {
  return localStorage.getItem(SESSION_KEY);
}

/** Server snapshot: storage does not exist while the static page is prerendered. */
function notInBrowser(): undefined {
  return undefined;
}

export function useAuth(config: AuthConfig): UseAuthResult {
  const [notice, setNotice] = useState<string | null>(null);
  const raw = useSyncExternalStore<string | null | undefined>(
    subscribe,
    readStoredSession,
    notInBrowser,
  );
  const session = raw ? parseSession(raw) : null;
  let status: AuthStatus = session ? 'signed-in' : 'signed-out';
  if (raw === undefined) status = 'loading';

  const signIn = useCallback(
    (mode: SignInMode) => {
      // Fails only without Web Crypto (e.g. a non-HTTPS origin other than localhost).
      startSignIn(config, mode).catch(() => {
        setNotice('This browser could not start sign-in securely. Open the site over HTTPS.');
      });
    },
    [config],
  );

  const handleSignOut = useCallback(() => {
    signOut(config);
    notifySessionChanged();
  }, [config]);

  const expire = useCallback((rejectedToken: string) => {
    // A late 401 from an old token (e.g. another tab already signed in again) must not
    // remove the newer session.
    const current = readStoredSession();
    if (current === null || parseSession(current)?.accessToken !== rejectedToken) return;
    clearSession();
    setNotice(SESSION_EXPIRED);
    notifySessionChanged();
  }, []);

  // A session stored earlier that has expired since then: same message as a rejected one.
  const expiredOnLoad = typeof raw === 'string' && session === null;

  return {
    status,
    session,
    notice: notice ?? (expiredOnLoad ? SESSION_EXPIRED : null),
    signIn,
    signOut: handleSignOut,
    expire,
  };
}
