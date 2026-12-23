'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import type { Session } from '@/lib/auth';
import { AuthError, hasRefreshToken, renewSession, signIn, signOut } from '@/lib/auth';
import type { AuthConfig } from '@/lib/auth-config';

type AuthStatus = 'loading' | 'signed-out' | 'signed-in';

interface UseAuthResult {
  status: AuthStatus;
  session: Session | null;
  /** Why the user is signed out, e.g. an expired session. */
  notice: string | null;
  /** Signs in with email and password; rejects with AuthError (shown by the sign-in form). */
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => void;
  /** The current access token; read at request time, so a renewed token is used right away. */
  getAccessToken: () => string | null;
  /**
   * Called after the API rejected `rejectedToken`: renews the session once (concurrent callers
   * share the renewal) and resolves to the new token, or to null when the user must sign in again.
   */
  renewAccessToken: (rejectedToken: string) => Promise<string | null>;
}

const SESSION_EXPIRED = 'Your session has expired. Please sign in again.';

// sessionStorage has no change events within a tab; the snapshot is read on every render.
function subscribeNever(): () => void {
  return () => undefined;
}

/** Server snapshot: storage does not exist while the static page is prerendered. */
function notInBrowser(): null {
  return null;
}
/** Renew this long before the access token expires, so requests never race the expiry. */
const RENEW_BEFORE_EXPIRY_MS = 60_000;

export function useAuth(config: AuthConfig): UseAuthResult {
  const [session, setSession] = useState<Session | null>(null);
  // True once the first restore attempt of this page has finished.
  const [restored, setRestored] = useState(false);
  const canRestore = useSyncExternalStore(subscribeNever, hasRefreshToken, notInBrowser);
  const [notice, setNotice] = useState<string | null>(null);
  // Request code reads the token through refs, outside React's render cycle.
  const sessionRef = useRef<Session | null>(null);
  const renewal = useRef<Promise<Session | null> | null>(null);
  const signedOut = useRef(false);

  const renew = useCallback((): Promise<Session | null> => {
    renewal.current ??= renewSession(config)
      .then(
        (renewed) => {
          // Called only with a refresh token in hand, so null means the user pool refused it.
          if (!renewed) setNotice(SESSION_EXPIRED);
          return renewed;
        },
        (cause: unknown) => {
          // User pool unreachable: the refresh token is kept, so a reload can still restore.
          setNotice(cause instanceof AuthError ? cause.message : SESSION_EXPIRED);
          return null;
        },
      )
      .then((renewed) => {
        // The user signed out while the renewal was in flight: keep them signed out.
        if (signedOut.current) return null;
        sessionRef.current = renewed;
        setSession(renewed);
        setRestored(true);
        return renewed;
      })
      .finally(() => {
        renewal.current = null;
      });
    return renewal.current;
  }, [config]);

  // Restore the session of this tab after a load or reload.
  useEffect(() => {
    if (hasRefreshToken()) void renew();
  }, [renew]);

  // Renew shortly before the access token expires.
  useEffect(() => {
    if (!session) return undefined;
    const timer = setTimeout(
      () => void renew(),
      Math.max(0, session.expiresAt - Date.now() - RENEW_BEFORE_EXPIRY_MS),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [session, renew]);

  const handleSignIn = useCallback(
    async (email: string, password: string) => {
      const signedIn = await signIn(config, email, password);
      signedOut.current = false;
      sessionRef.current = signedIn;
      setNotice(null);
      setSession(signedIn);
    },
    [config],
  );

  const handleSignOut = useCallback(() => {
    signedOut.current = true;
    sessionRef.current = null;
    setSession(null);
    signOut(config);
  }, [config]);

  const getAccessToken = useCallback(() => sessionRef.current?.accessToken ?? null, []);

  const renewAccessToken = useCallback(
    async (rejectedToken: string) => {
      const current = sessionRef.current;
      // Already renewed by another request (or signed out): no second renewal.
      if (current?.accessToken !== rejectedToken) return current?.accessToken ?? null;
      return (await renew())?.accessToken ?? null;
    },
    [renew],
  );

  let status: AuthStatus = 'signed-out';
  if (session) status = 'signed-in';
  else if (canRestore === null || (canRestore && !restored)) status = 'loading';

  return {
    status,
    session,
    notice,
    signIn: handleSignIn,
    signOut: handleSignOut,
    getAccessToken,
    renewAccessToken,
  };
}
