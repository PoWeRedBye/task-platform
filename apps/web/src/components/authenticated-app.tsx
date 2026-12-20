'use client';

import { useMemo } from 'react';

import { AccountBar } from '@/components/account-bar';
import { LoadingPanel } from '@/components/loading-panel';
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
  const { status, session, notice, signIn, signOut, getAccessToken, renewAccessToken } =
    useAuth(config);
  // One client for the whole session: it reads the current token per request, so a renewed
  // token is picked up without reloading the task list.
  const client = useMemo(
    () => createApiClient({ getAccessToken, renewAccessToken }),
    [getAccessToken, renewAccessToken],
  );

  if (status === 'loading') return <LoadingPanel label="Loading…" />;
  if (!session) {
    return (
      <SignedOutPanel notice={notice} googleEnabled={config.googleEnabled} onSignIn={signIn} />
    );
  }
  return (
    <>
      <AccountBar email={session.email} onSignOut={signOut} />
      {/* Keyed by user: another user signing in starts from an empty board instead of showing
          the previous user's tasks while loading; a renewed token keeps the board as it is. */}
      <TaskBoard key={session.userId} client={client} userId={session.userId} />
    </>
  );
}
