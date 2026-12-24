import type { InvitationDto } from '@task-platform/api-types-generator';

import { PendingInvitationItem } from '@/components/pending-invitation-item';

interface PendingInvitationListProps {
  invitations: InvitationDto[];
  onRevoke: (invitationId: string) => Promise<void>;
}

export function PendingInvitationList({
  invitations,
  onRevoke,
}: Readonly<PendingInvitationListProps>) {
  return (
    <ul className="item-list" aria-label="Pending invitations">
      {invitations.map((invitation) => (
        <PendingInvitationItem key={invitation.id} invitation={invitation} onRevoke={onRevoke} />
      ))}
    </ul>
  );
}
