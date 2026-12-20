'use client';

import { useMemo } from 'react';

import { AccountBar } from '@/components/account-bar';
import { SignedOutPanel } from '@/components/signed-out-panel';
import { TaskBoard } from '@/components/task-board';
import { useAuth } from '@/hooks/use-auth';
import { createApiClient } from '@/lib/api-client';
import type { AuthConfig } from '@/lib/auth-config';

interface AuthenticatedAppProps {
  config: AuthConfig;
}

/** Signed-out welcome panel, or the signed-in user's account bar and tasks. */
export function AuthenticatedApp({ config }: Readonly<AuthenticatedAppProps>) {
  const { status, session, notice, signIn, signOut, expire } = useAuth(config);
  const accessToken = session?.accessToken ?? null;
  // A new client per token, so the task list reloads after sign-in.
  const client = useMemo(
    () => createApiClient({ getAccessToken: () => accessToken, onUnauthorized: expire }),
    [accessToken, expire],
  );

  if (status === 'loading') return null;
  if (!session) {
    return (
      <SignedOutPanel notice={notice} googleEnabled={config.googleEnabled} onSignIn={signIn} />
    );
  }
  return (
    <>
      <AccountBar email={session.email} onSignOut={signOut} />
      {/* Keyed by token: another user signing in (e.g. in another tab) starts from an empty
          board instead of showing the previous user's tasks while loading. */}
      <TaskBoard key={session.accessToken} client={client} />
    </>
  );
}
