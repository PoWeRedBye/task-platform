import type { InvitationDto } from '@task-platform/api-types-generator';

import { ActionButton } from '@/components/action-button';

interface PendingInvitationItemProps {
  invitation: InvitationDto;
  onRevoke: (invitationId: string) => Promise<void>;
}

export function PendingInvitationItem({
  invitation,
  onRevoke,
}: Readonly<PendingInvitationItemProps>) {
  return (
    <li className="item-list__item">
      <div className="item-list__main">
        <span className="item-list__title">{invitation.email}</span>
        <span className="item-list__date">Invited</span>
      </div>
      <ActionButton
        label="Revoke"
        pendingLabel="Revoking…"
        ariaLabel={`Revoke the invitation of ${invitation.email}`}
        onAction={() => onRevoke(invitation.id)}
        failureMessage="Could not revoke the invitation."
      />
    </li>
  );
}
