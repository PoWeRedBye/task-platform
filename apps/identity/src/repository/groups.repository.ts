import type {
  Group,
  Invitation,
  Member,
  NewGroup,
  NewInvitation,
  Person,
  ReceivedInvitation,
} from '../interfaces/index.js';

/**
 * Persistence port for groups, their members and pending invitations (one aggregate). The
 * services depend on this abstract class (also the DI token) instead of Prisma.
 *
 * Unique rules are enforced by the database and reported as ConflictError: a user is in at most
 * one group, and an email address has at most one pending invitation per group.
 */
export abstract class GroupsRepository {
  /** The group the user is a member of, or null. */
  abstract findGroupOf(userId: string): Promise<Group | null>;
  /** Creates the group with its admin as the first member. */
  abstract createGroup(group: NewGroup): Promise<Group>;
  /** Deletes the group with its memberships and invitations. */
  abstract deleteGroup(groupId: string): Promise<void>;
  /** Members in the order they joined. */
  abstract listMembers(groupId: string): Promise<Member[]>;
  /** Resolves false when the user is not a member of this group. */
  abstract removeMember(groupId: string, userId: string): Promise<boolean>;
  abstract hasMemberWithEmail(groupId: string, email: string): Promise<boolean>;
  /** Members plus pending invitations: what the group size limit counts. */
  abstract countSeats(groupId: string): Promise<number>;
  abstract createInvitation(invitation: NewInvitation): Promise<Invitation>;
  /** Pending invitations of the group, oldest first. */
  abstract listInvitations(groupId: string): Promise<Invitation[]>;
  /** Resolves false when the group has no such invitation. */
  abstract deleteInvitation(groupId: string, invitationId: string): Promise<boolean>;
  /** Pending invitations addressed to the email address, newest first, at most `limit`. */
  abstract listReceivedInvitations(email: string, limit: number): Promise<ReceivedInvitation[]>;
  /**
   * In one transaction: deletes the invitation addressed to the person and adds them to its
   * group. Resolves the group, or null when no such invitation is addressed to them.
   */
  abstract acceptInvitation(invitationId: string, person: Person): Promise<Group | null>;
  /** Resolves false when no such invitation is addressed to the email address. */
  abstract deleteReceivedInvitation(email: string, invitationId: string): Promise<boolean>;
}
