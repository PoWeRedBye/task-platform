'use client';

import type { ReactNode } from 'react';

import type { GroupDto } from '@task-platform/api-types-generator';

import { ActionButton } from '@/components/action-button';
import { EmptyState } from '@/components/empty-state';
import { ErrorPanel } from '@/components/error-panel';
import { InviteForm } from '@/components/invite-form';
import { LoadingPanel } from '@/components/loading-panel';
import { MemberList } from '@/components/member-list';
import { PendingInvitationList } from '@/components/pending-invitation-list';
import { useGroup } from '@/hooks/use-group';
import type { IdentityClient } from '@/lib/identity-client';

interface GroupPanelProps {
  client: IdentityClient;
  userId: string;
  group: GroupDto;
}

/** The signed-in user's group: members for everyone; invitations and removal for the admin. */
export function GroupPanel({ client, userId, group }: Readonly<GroupPanelProps>) {
  const { members, invitations, invite, revoke, removeMember, exit } = useGroup(
    client,
    userId,
    group,
  );

  let memberContent: ReactNode;
  if (members.state === 'loading') {
    memberContent = <LoadingPanel label="Loading members…" />;
  } else if (members.state === 'error') {
    memberContent = (
      <ErrorPanel
        message={members.error ?? 'Could not load the members.'}
        onRetry={members.reload}
      />
    );
  } else {
    memberContent = (
      <MemberList members={members.items} onRemove={group.isAdmin ? removeMember : undefined} />
    );
  }

  let invitationContent: ReactNode;
  if (invitations.state === 'loading') {
    invitationContent = <LoadingPanel label="Loading invitations…" />;
  } else if (invitations.state === 'error') {
    invitationContent = (
      <ErrorPanel
        message={invitations.error ?? 'Could not load the invitations.'}
        onRetry={invitations.reload}
      />
    );
  } else if (invitations.items.length === 0) {
    invitationContent = (
      <EmptyState title="No pending invitations" hint="Invite someone by email address above." />
    );
  } else {
    invitationContent = <PendingInvitationList invitations={invitations.items} onRevoke={revoke} />;
  }

  return (
    <div className="team">
      <div className="team__header">
        <div>
          <h3 className="team__name">{group.name}</h3>
          <span className="team__role">{group.isAdmin ? 'You are the admin' : 'Member'}</span>
        </div>
        {group.isAdmin ? (
          <ActionButton
            label="Delete group"
            pendingLabel="Deleting…"
            variant="danger"
            onAction={exit}
            failureMessage="Could not delete the group."
          />
        ) : (
          <ActionButton
            label="Leave group"
            pendingLabel="Leaving…"
            onAction={exit}
            failureMessage="Could not leave the group."
          />
        )}
      </div>
      <h4 className="team__subtitle">Members</h4>
      {memberContent}
      {group.isAdmin && (
        <>
          <InviteForm onInvite={invite} />
          <h4 className="team__subtitle">Pending invitations</h4>
          {invitationContent}
        </>
      )}
    </div>
  );
}
