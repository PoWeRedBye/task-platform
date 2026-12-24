/** A team. Its creator is the admin: the only member who can invite, remove members or delete it. */
export interface Group {
  id: string;
  name: string;
  /** Cognito `sub` of the admin, who is also a member. */
  adminId: string;
  createdAt: Date;
}

export interface Member {
  /** Cognito `sub` of the member. */
  userId: string;
  email: string;
  joinedAt: Date;
}

/** A group with its members in the order they joined. */
export interface GroupMembers {
  group: Group;
  members: Member[];
}

/** A pending invitation as the group admin sees it. */
export interface Invitation {
  id: string;
  /** Lower-case email address the invitation is addressed to. */
  email: string;
  createdAt: Date;
}

/** A pending invitation as the invitee sees it. */
export interface ReceivedInvitation {
  id: string;
  groupId: string;
  groupName: string;
  invitedByEmail: string;
  createdAt: Date;
}

/** A signed-in user with the email address the user pool has for them (lower case). */
export interface Person {
  id: string;
  email: string;
}

/** The signed-in user's view of themselves: who they are and their group, if any. */
export interface Profile extends Person {
  group: Group | null;
}

export interface NewGroup {
  name: string;
  admin: Person;
}

export interface NewInvitation {
  groupId: string;
  email: string;
  invitedByEmail: string;
}
