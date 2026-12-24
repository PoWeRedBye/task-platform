import { Injectable } from '@nestjs/common';

import { ConflictError, withDatabaseErrors } from '@task-platform/nest-common';

import { PrismaService } from '../database/index.js';
import type { Prisma } from '../generated/prisma/client.js';
import type {
  Group,
  Invitation,
  Member,
  NewGroup,
  NewInvitation,
  Person,
  ReceivedInvitation,
} from '../interfaces/index.js';
import { GroupsRepository } from './groups.repository.js';

const groupSelect = {
  id: true,
  name: true,
  adminId: true,
  createdAt: true,
} satisfies Prisma.GroupSelect;
const memberSelect = {
  userId: true,
  email: true,
  joinedAt: true,
} satisfies Prisma.MembershipSelect;
const invitationSelect = {
  id: true,
  email: true,
  createdAt: true,
} satisfies Prisma.InvitationSelect;

const ALREADY_IN_A_GROUP = 'You are already in a group';

@Injectable()
export class PrismaGroupsRepository extends GroupsRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findGroupOf(userId: string): Promise<Group | null> {
    const membership = await withDatabaseErrors(() =>
      this.prisma.membership.findUnique({
        where: { userId },
        select: { group: { select: groupSelect } },
      }),
    );
    return membership?.group ?? null;
  }

  async createGroup({ name, admin }: NewGroup): Promise<Group> {
    // One statement: the group and the admin's membership are created together or not at all.
    return withUniqueRule(ALREADY_IN_A_GROUP, () =>
      this.prisma.group.create({
        data: {
          name,
          adminId: admin.id,
          members: { create: { userId: admin.id, email: admin.email } },
        },
        select: groupSelect,
      }),
    );
  }

  async deleteGroup(groupId: string): Promise<void> {
    // Memberships and invitations go with it (ON DELETE CASCADE).
    await withDatabaseErrors(() => this.prisma.group.deleteMany({ where: { id: groupId } }));
  }

  async listMembers(groupId: string): Promise<Member[]> {
    return withDatabaseErrors(() =>
      this.prisma.membership.findMany({
        where: { groupId },
        select: memberSelect,
        orderBy: [{ joinedAt: 'asc' }, { userId: 'asc' }],
      }),
    );
  }

  async removeMember(groupId: string, userId: string): Promise<boolean> {
    const result = await withDatabaseErrors(() =>
      this.prisma.membership.deleteMany({ where: { groupId, userId } }),
    );
    return result.count > 0;
  }

  async hasMemberWithEmail(groupId: string, email: string): Promise<boolean> {
    const count = await withDatabaseErrors(() =>
      this.prisma.membership.count({ where: { groupId, email } }),
    );
    return count > 0;
  }

  async countSeats(groupId: string): Promise<number> {
    const [members, invitations] = await withDatabaseErrors(() =>
      Promise.all([
        this.prisma.membership.count({ where: { groupId } }),
        this.prisma.invitation.count({ where: { groupId } }),
      ]),
    );
    return members + invitations;
  }

  async createInvitation(invitation: NewInvitation): Promise<Invitation> {
    return withUniqueRule('This email address is already invited', () =>
      this.prisma.invitation.create({ data: invitation, select: invitationSelect }),
    );
  }

  async listInvitations(groupId: string): Promise<Invitation[]> {
    return withDatabaseErrors(() =>
      this.prisma.invitation.findMany({
        where: { groupId },
        select: invitationSelect,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    );
  }

  async deleteInvitation(groupId: string, invitationId: string): Promise<boolean> {
    const result = await withDatabaseErrors(() =>
      this.prisma.invitation.deleteMany({ where: { id: invitationId, groupId } }),
    );
    return result.count > 0;
  }

  async listReceivedInvitations(email: string, limit: number): Promise<ReceivedInvitation[]> {
    const rows = await withDatabaseErrors(() =>
      this.prisma.invitation.findMany({
        where: { email },
        select: {
          id: true,
          groupId: true,
          invitedByEmail: true,
          createdAt: true,
          group: { select: { name: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
      }),
    );
    return rows.map(({ group, ...invitation }) => ({ ...invitation, groupName: group.name }));
  }

  async acceptInvitation(invitationId: string, person: Person): Promise<Group | null> {
    return withUniqueRule(ALREADY_IN_A_GROUP, () =>
      this.prisma.$transaction(async (tx) => {
        const invitation = await tx.invitation.findFirst({
          where: { id: invitationId, email: person.email },
          select: { groupId: true, group: { select: groupSelect } },
        });
        if (!invitation) return null;
        // Revoked or accepted in the meantime: only one of the concurrent requests deletes it.
        const deleted = await tx.invitation.deleteMany({ where: { id: invitationId } });
        if (deleted.count === 0) return null;
        // The membership's primary key is the user id: joining a second group fails here and
        // rolls the deletion back.
        await tx.membership.create({
          data: { userId: person.id, groupId: invitation.groupId, email: person.email },
        });
        return invitation.group;
      }),
    );
  }

  async deleteReceivedInvitation(email: string, invitationId: string): Promise<boolean> {
    const result = await withDatabaseErrors(() =>
      this.prisma.invitation.deleteMany({ where: { id: invitationId, email } }),
    );
    return result.count > 0;
  }
}

/** Runs the operation; a unique constraint violation (P2002) becomes ConflictError(message). */
async function withUniqueRule<T>(message: string, operation: () => Promise<T>): Promise<T> {
  try {
    return await withDatabaseErrors(operation);
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(message, { cause: error });
    throw error;
  }
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'P2002';
}
