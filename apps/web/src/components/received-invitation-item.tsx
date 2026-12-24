import type { ReceivedInvitationDto } from '@task-platform/api-types-generator';

import { ActionButton } from '@/components/action-button';

interface ReceivedInvitationItemProps {
  invitation: ReceivedInvitationDto;
  onAccept: (invitationId: string) => Promise<unknown>;
  onDecline: (invitationId: string) => Promise<void>;
}

export function ReceivedInvitationItem({
  invitation,
  onAccept,
  onDecline,
}: Readonly<ReceivedInvitationItemProps>) {
  return (
    <li className="item-list__item">
      <div className="item-list__main">
        <span className="item-list__title">{invitation.groupName}</span>
        <span className="item-list__date">Invited by {invitation.invitedByEmail}</span>
      </div>
      <div className="item-list__actions">
        <ActionButton
          label="Join"
          pendingLabel="Joining…"
          ariaLabel={`Join ${invitation.groupName}`}
          variant="primary"
          onAction={() => onAccept(invitation.id)}
          failureMessage="Could not join the group."
        />
        <ActionButton
          label="Decline"
          pendingLabel="Declining…"
          ariaLabel={`Decline the invitation to ${invitation.groupName}`}
          onAction={() => onDecline(invitation.id)}
          failureMessage="Could not decline the invitation."
        />
      </div>
    </li>
  );
}
