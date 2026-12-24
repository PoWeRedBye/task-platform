import type { MemberDto } from '@task-platform/api-types-generator';

import { MemberItem } from '@/components/member-item';

interface MemberListProps {
  members: MemberDto[];
  /** Set for the admin: every other member gets a remove button. */
  onRemove?: (userId: string) => Promise<void>;
}

export function MemberList({ members, onRemove }: Readonly<MemberListProps>) {
  return (
    <ul className="item-list" aria-label="Members">
      {members.map((member) => (
        <MemberItem
          key={member.userId}
          member={member}
          onRemove={member.isAdmin ? undefined : onRemove}
        />
      ))}
    </ul>
  );
}
