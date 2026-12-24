import type { ReceivedInvitationDto } from '@task-platform/api-types-generator';

import { ReceivedInvitationItem } from '@/components/received-invitation-item';

interface ReceivedInvitationListProps {
  invitations: ReceivedInvitationDto[];
  onAccept: (invitationId: string) => Promise<unknown>;
  onDecline: (invitationId: string) => Promise<void>;
}

export function ReceivedInvitationList({
  invitations,
  onAccept,
  onDecline,
}: Readonly<ReceivedInvitationListProps>) {
  return (
    <ul className="item-list" aria-label="Invitations">
      {invitations.map((invitation) => (
        <ReceivedInvitationItem
          key={invitation.id}
          invitation={invitation}
          onAccept={onAccept}
          onDecline={onDecline}
        />
      ))}
    </ul>
  );
}
