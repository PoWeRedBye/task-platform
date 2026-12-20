'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { browserAuthDeps } from '@/hooks/use-auth';
import {
  type AuthConfig,
  type CompleteSignInDeps,
  completeSignIn,
  readAuthConfig,
} from '@/lib/auth';

export interface AuthCallbackProps {
  config?: AuthConfig | null;
  search?: () => URLSearchParams;
  deps?: () => CompleteSignInDeps;
  redirect?: (path: string) => void;
}

/** Landing page of the Cognito redirect: exchanges the code, then returns to the task list. */
export function AuthCallback({
  config = readAuthConfig(),
  search = () => new URLSearchParams(window.location.search),
  deps = () => ({ ...browserAuthDeps(), fetch: (input, init) => fetch(input, init) }),
  redirect = (path) => {
    window.location.replace(path);
  },
}: AuthCallbackProps) {
  const [error, setError] = useState<string | null>(null);
  // StrictMode runs effects twice in development; the one-time code must be exchanged once.
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !config) return;
    started.current = true;
    completeSignIn(config, search(), deps())
      .then(() => {
        redirect('/');
      })
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : 'Sign-in failed. Please try again.');
      });
  }, [config, search, deps, redirect]);

  return (
    <main className="page">
      <section className="card">
        {error || !config ? (
          <div role="alert">
            <p>{error ?? 'Sign-in is not configured.'}</p>
            <Link className="button" href="/">
              Back to tasks
            </Link>
          </div>
        ) : (
          <p role="status">Signing you in…</p>
        )}
      </section>
    </main>
  );
}
