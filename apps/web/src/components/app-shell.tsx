'use client';

import { useMemo } from 'react';

import { HealthIndicator } from '@/components/health-indicator';
import { SignedOutPanel } from '@/components/signed-out-panel';
import { TaskBoard } from '@/components/task-board';
import { type BrowserAuthDeps, browserAuthDeps, useAuth } from '@/hooks/use-auth';
import { useHealth } from '@/hooks/use-health';
import { API_URL, type ApiClient, createApiClient, publicApiClient } from '@/lib/api-client';
import { type AuthConfig, readAuthConfig } from '@/lib/auth';

export interface AppShellProps {
  authConfig?: AuthConfig | null;
  publicClient?: ApiClient;
  /** Builds the authenticated client; injectable for tests. */
  createClient?: (getToken: () => string | null, onUnauthorized: () => void) => ApiClient;
  getDeps?: () => BrowserAuthDeps;
}

const defaultCreateClient: NonNullable<AppShellProps['createClient']> = (
  getAccessToken,
  onUnauthorized,
) => createApiClient(API_URL, undefined, { getAccessToken, onUnauthorized });

export function AppShell({
  authConfig = readAuthConfig(),
  publicClient = publicApiClient,
  createClient = defaultCreateClient,
  getDeps = browserAuthDeps,
}: AppShellProps) {
  const health = useHealth(publicClient);

  return (
    <main className="page">
      <header className="page__header">
        <h1>Tasks</h1>
        <HealthIndicator state={health} />
      </header>
      {authConfig ? (
        <AuthenticatedApp config={authConfig} createClient={createClient} getDeps={getDeps} />
      ) : (
        <section className="card panel panel--error" role="alert">
          <p>
            Sign-in is not configured: set NEXT_PUBLIC_COGNITO_DOMAIN and
            NEXT_PUBLIC_COGNITO_CLIENT_ID for the build.
          </p>
        </section>
      )}
    </main>
  );
}

function AuthenticatedApp({
  config,
  createClient,
  getDeps,
}: {
  config: AuthConfig;
  createClient: NonNullable<AppShellProps['createClient']>;
  getDeps: () => BrowserAuthDeps;
}) {
  const auth = useAuth(config, getDeps);
  const accessToken = auth.session?.accessToken ?? null;
  const { expire } = auth;
  // A new client per token, so hooks that depend on the client reload after sign-in.
  const client = useMemo(
    () => createClient(() => accessToken, expire),
    [createClient, accessToken, expire],
  );

  if (auth.status === 'loading') return null;
  if (auth.status === 'signed-out') {
    return (
      <SignedOutPanel
        notice={auth.notice}
        googleEnabled={config.googleEnabled}
        onSignIn={auth.signIn}
      />
    );
  }
  return (
    <>
      <section className="card account" aria-label="Account">
        <span className="account__email">{auth.session?.email ?? 'Signed in'}</span>
        <button type="button" className="button button--secondary" onClick={auth.signOut}>
          Sign out
        </button>
      </section>
      <TaskBoard client={client} />
    </>
  );
}
