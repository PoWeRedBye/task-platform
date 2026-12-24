'use client';

import type { ReactNode } from 'react';

import { EmptyState } from '@/components/empty-state';
import { ErrorPanel } from '@/components/error-panel';
import { LoadingPanel } from '@/components/loading-panel';
import { ReceivedInvitationList } from '@/components/received-invitation-list';
import { useReceivedInvitations } from '@/hooks/use-received-invitations';
import type { IdentityClient } from '@/lib/identity-client';

interface ReceivedInvitationsProps {
  client: IdentityClient;
  userId: string;
}

/** Invitations addressed to the signed-in user, for someone who is in no group yet. */
export function ReceivedInvitations({ client, userId }: Readonly<ReceivedInvitationsProps>) {
  const { invitations, state, error, reload, accept, decline } = useReceivedInvitations(
    client,
    userId,
  );

  let content: ReactNode;
  if (state === 'loading') {
    content = <LoadingPanel label="Loading invitations…" />;
  } else if (state === 'error') {
    content = <ErrorPanel message={error ?? 'Could not load invitations.'} onRetry={reload} />;
  } else if (invitations.length === 0) {
    content = (
      <EmptyState
        title="No invitations"
        hint="When a group admin invites your email address, the invitation shows up here."
      />
    );
  } else {
    content = (
      <ReceivedInvitationList invitations={invitations} onAccept={accept} onDecline={decline} />
    );
  }

  return (
    <div className="team">
      <h3 className="team__subtitle">Invitations</h3>
      {content}
    </div>
  );
}
