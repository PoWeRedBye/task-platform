import { ConflictError, ForbiddenError, InvalidAccessTokenError } from '@task-platform/nest-common';

import type {
  Group,
  Invitation,
  Member,
  NewGroup,
  NewInvitation,
  Person,
  ReceivedInvitation,
} from '../../src/interfaces/index.js';
import { GroupsRepository } from '../../src/repository/index.js';
import { UserDirectory } from '../../src/services/index.js';

interface StoredInvitation extends Invitation {
  groupId: string;
  invitedByEmail: string;
}

/**
 * In-memory GroupsRepository with the same rules as the database: one group per user, one
 * pending invitation per address and group, cascading deletes. Ids are UUIDs as in Postgres.
 */
export class InMemoryGroupsRepository extends GroupsRepository {
  readonly groups: Group[] = [];
  readonly members: (Member & { groupId: string })[] = [];
  readonly invitations: StoredInvitation[] = [];
  failWith: Error | undefined;
  private sequence = 0;

  findGroupOf(userId: string): Promise<Group | null> {
    return this.run(() => {
      const membership = this.members.find((member) => member.userId === userId);
      return this.groups.find((group) => group.id === membership?.groupId) ?? null;
    });
  }

  createGroup({ name, admin }: NewGroup): Promise<Group> {
    return this.run(() => {
      this.assertNotMember(admin.id);
      const group = { id: this.nextId(), name, adminId: admin.id, createdAt: this.nextDate() };
      this.groups.push(group);
      this.members.push({
        ...admin,
        userId: admin.id,
        groupId: group.id,
        joinedAt: group.createdAt,
      });
      return group;
    });
  }

  deleteGroup(groupId: string): Promise<void> {
    return this.run(() => {
      remove(this.groups, (group) => group.id === groupId);
      remove(this.members, (member) => member.groupId === groupId);
      remove(this.invitations, (invitation) => invitation.groupId === groupId);
    });
  }

  listMembers(groupId: string): Promise<Member[]> {
    return this.run(() =>
      this.members
        .filter((member) => member.groupId === groupId)
        .map(({ userId, email, joinedAt }) => ({ userId, email, joinedAt })),
    );
  }

  removeMember(groupId: string, userId: string): Promise<boolean> {
    return this.run(() =>
      remove(this.members, (member) => member.groupId === groupId && member.userId === userId),
    );
  }

  hasMemberWithEmail(groupId: string, email: string): Promise<boolean> {
    return this.run(() =>
      this.members.some((member) => member.groupId === groupId && member.email === email),
    );
  }

  countSeats(groupId: string): Promise<number> {
    return this.run(
      () =>
        this.members.filter((member) => member.groupId === groupId).length +
        this.invitations.filter((invitation) => invitation.groupId === groupId).length,
    );
  }

  createInvitation(invitation: NewInvitation): Promise<Invitation> {
    return this.run(() => {
      if (
        this.invitations.some(
          (stored) => stored.groupId === invitation.groupId && stored.email === invitation.email,
        )
      ) {
        throw new ConflictError('This email address is already invited');
      }
      const stored = { ...invitation, id: this.nextId(), createdAt: this.nextDate() };
      this.invitations.push(stored);
      return { id: stored.id, email: stored.email, createdAt: stored.createdAt };
    });
  }

  listInvitations(groupId: string): Promise<Invitation[]> {
    return this.run(() =>
      this.invitations
        .filter((invitation) => invitation.groupId === groupId)
        .map(({ id, email, createdAt }) => ({ id, email, createdAt })),
    );
  }

  deleteInvitation(groupId: string, invitationId: string): Promise<boolean> {
    return this.run(() =>
      remove(
        this.invitations,
        (invitation) => invitation.groupId === groupId && invitation.id === invitationId,
      ),
    );
  }

  listReceivedInvitations(email: string, limit: number): Promise<ReceivedInvitation[]> {
    return this.run(() =>
      this.invitations
        .filter((invitation) => invitation.email === email)
        .reverse()
        .slice(0, limit)
        .map(({ id, groupId, invitedByEmail, createdAt }) => ({
          id,
          groupId,
          groupName: this.groups.find((group) => group.id === groupId)?.name ?? '',
          invitedByEmail,
          createdAt,
        })),
    );
  }

  acceptInvitation(invitationId: string, person: Person): Promise<Group | null> {
    return this.run(() => {
      const invitation = this.invitations.find(
        (stored) => stored.id === invitationId && stored.email === person.email,
      );
      if (!invitation) return null;
      this.assertNotMember(person.id);
      remove(this.invitations, (stored) => stored.id === invitationId);
      this.members.push({
        userId: person.id,
        email: person.email,
        groupId: invitation.groupId,
        joinedAt: this.nextDate(),
      });
      return this.groups.find((group) => group.id === invitation.groupId) ?? null;
    });
  }

  deleteReceivedInvitation(email: string, invitationId: string): Promise<boolean> {
    return this.run(() =>
      remove(
        this.invitations,
        (invitation) => invitation.email === email && invitation.id === invitationId,
      ),
    );
  }

  private assertNotMember(userId: string): void {
    if (this.members.some((member) => member.userId === userId)) {
      throw new ConflictError('You are already in a group');
    }
  }

  private run<T>(operation: () => T): Promise<T> {
    if (this.failWith) return Promise.reject(this.failWith);
    try {
      return Promise.resolve(operation());
    } catch (error) {
      return Promise.reject(error as Error);
    }
  }

  private nextId(): string {
    this.sequence += 1;
    return `0194f000-0000-7000-8000-${this.sequence.toString(16).padStart(12, '0')}`;
  }

  private nextDate(): Date {
    return new Date(Date.UTC(2026, 0, 1, 0, 0, this.sequence));
  }
}

/** Removes matching items in place; true when something was removed. */
function remove<T>(items: T[], matches: (item: T) => boolean): boolean {
  const before = items.length;
  items.splice(0, items.length, ...items.filter((item) => !matches(item)));
  return items.length < before;
}

/**
 * User directory for tests, paired with FakeAccessTokenVerifier: token `test.<id>` belongs to
 * `<id>@example.test`. Tokens listed in `unverified` have an unverified address; `failWith`
 * simulates an unreachable user pool.
 */
export class FakeUserDirectory extends UserDirectory {
  readonly unverified = new Set<string>();
  failWith: Error | undefined;

  verifiedEmail(accessToken: string): Promise<string> {
    if (this.failWith) return Promise.reject(this.failWith);
    const id = /^test\.(.+)$/.exec(accessToken)?.[1];
    if (!id) return Promise.reject(new InvalidAccessTokenError());
    if (this.unverified.has(accessToken)) {
      return Promise.reject(new ForbiddenError('Confirm your email address first'));
    }
    return Promise.resolve(`${id}@example.test`);
  }
}
