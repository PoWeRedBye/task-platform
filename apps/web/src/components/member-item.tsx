import type { MemberDto } from '@task-platform/api-types-generator';

import { ActionButton } from '@/components/action-button';

interface MemberItemProps {
  member: MemberDto;
  /** Set when the signed-in user may remove this member (the admin, for other members). */
  onRemove?: (userId: string) => Promise<void>;
}

export function MemberItem({ member, onRemove }: Readonly<MemberItemProps>) {
  return (
    <li className="item-list__item">
      <div className="item-list__main">
        <span className="item-list__title">{member.email}</span>
        <span className="item-list__date">{member.isAdmin ? 'Admin' : 'Member'}</span>
      </div>
      {onRemove && (
        <ActionButton
          label="Remove"
          pendingLabel="Removing…"
          ariaLabel={`Remove ${member.email}`}
          variant="danger"
          onAction={() => onRemove(member.userId)}
          failureMessage="Could not remove the member."
        />
      )}
    </li>
  );
}
