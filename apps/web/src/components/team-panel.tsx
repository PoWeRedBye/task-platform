'use client';

import type { ReactNode } from 'react';

import { CreateGroupForm } from '@/components/create-group-form';
import { ErrorPanel } from '@/components/error-panel';
import { GroupPanel } from '@/components/group-panel';
import { LoadingPanel } from '@/components/loading-panel';
import { ReceivedInvitations } from '@/components/received-invitations';
import { useProfile } from '@/hooks/use-profile';
import type { IdentityClient } from '@/lib/identity-client';

interface TeamPanelProps {
  /** Identity client signed in as the current user. */
  client: IdentityClient;
  /** Cognito `sub`: the cache key of this user's identity data. */
  userId: string;
}

/** The user's group, or (when in none) creating one and the invitations they received. */
export function TeamPanel({ client, userId }: Readonly<TeamPanelProps>) {
  const { profile, state, error, reload, createGroup } = useProfile(client, userId);

  let content: ReactNode;
  if (state === 'loading') {
    content = <LoadingPanel label="Loading your team…" />;
  } else if (state === 'error') {
    content = <ErrorPanel message={error ?? 'Could not load your team.'} onRetry={reload} />;
  } else if (profile?.group) {
    // Keyed by group: joining another group starts from empty member and invitation lists.
    content = (
      <GroupPanel key={profile.group.id} client={client} userId={userId} group={profile.group} />
    );
  } else {
    content = (
      <>
        <CreateGroupForm onCreate={createGroup} />
        <ReceivedInvitations client={client} userId={userId} />
      </>
    );
  }

  return (
    <section className="card team" aria-labelledby="team-heading">
      <h2 id="team-heading" className="card__title">
        Team
      </h2>
      {content}
    </section>
  );
}
