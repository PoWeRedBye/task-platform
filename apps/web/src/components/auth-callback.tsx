'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';

import { AuthError, completeSignIn } from '@/lib/auth';
import { readAuthConfig } from '@/lib/auth-config';
import { replaceLocation } from '@/lib/browser';

/** Landing page of the Cognito redirect: exchanges the code, then returns to the task list. */
export function AuthCallback() {
  const config = useMemo(() => readAuthConfig(), []);
  const [error, setError] = useState<string | null>(null);
  // StrictMode runs effects twice in development; the one-time code must be exchanged once.
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !config) return;
    started.current = true;
    completeSignIn(config)
      .then(() => {
        replaceLocation('/');
      })
      .catch((cause: unknown) => {
        setError(cause instanceof AuthError ? cause.message : 'Sign-in failed. Please try again.');
      });
  }, [config]);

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
