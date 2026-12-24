import { jest } from '@jest/globals';

import { ConflictError, DatabaseUnavailableError } from '@task-platform/nest-common';

import type { PrismaService } from '../database/index.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaGroupsRepository } from './prisma-groups.repository.js';

const createdAt = new Date('2026-12-01T00:00:00Z');
const group = { id: 'group-1', name: 'Team', adminId: 'admin-1', createdAt };
const groupSelect = { id: true, name: true, adminId: true, createdAt: true };
const person = { id: 'user-1', email: 'user@example.test' };

type Mock = jest.Mock<(...args: unknown[]) => Promise<unknown>>;
const mock = (): Mock => jest.fn<(...args: unknown[]) => Promise<unknown>>();

function setup() {
  const delegates = {
    group: { create: mock(), deleteMany: mock() },
    membership: {
      findUnique: mock(),
      findMany: mock(),
      deleteMany: mock(),
      count: mock(),
      create: mock(),
    },
    invitation: {
      create: mock(),
      findMany: mock(),
      findFirst: mock(),
      deleteMany: mock(),
      count: mock(),
    },
  };
  // $transaction runs the callback with the same delegates, like an interactive transaction.
  const prisma = {
    ...delegates,
    $transaction: jest.fn((callback: (tx: typeof delegates) => Promise<unknown>) =>
      callback(delegates),
    ),
  } as unknown as PrismaService;
  return { ...delegates, repository: new PrismaGroupsRepository(prisma) };
}

function knownError(code: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('failure', { code, clientVersion: 'test' });
}

describe('PrismaGroupsRepository', () => {
  it('finds the group through the user’s membership', async () => {
    const { membership, repository } = setup();
    membership.findUnique.mockResolvedValueOnce({ group }).mockResolvedValueOnce(null);

    await expect(repository.findGroupOf('user-1')).resolves.toEqual(group);
    await expect(repository.findGroupOf('user-2')).resolves.toBeNull();
    expect(membership.findUnique).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: { group: { select: groupSelect } },
    });
  });

  it('creates the group and the admin membership in one statement', async () => {
    const { group: groups, repository } = setup();
    groups.create.mockResolvedValue(group);

    await expect(repository.createGroup({ name: 'Team', admin: person })).resolves.toBe(group);
    expect(groups.create).toHaveBeenCalledWith({
      data: {
        name: 'Team',
        adminId: person.id,
        members: { create: { userId: person.id, email: person.email } },
      },
      select: groupSelect,
    });
  });

  it('reports a unique violation as ConflictError and connectivity as 503', async () => {
    const { group: groups, repository } = setup();
    groups.create.mockRejectedValueOnce(knownError('P2002'));
    const conflict: unknown = await repository
      .createGroup({ name: 'Team', admin: person })
      .catch((error: unknown) => error);
    expect(conflict).toBeInstanceOf(ConflictError);
    expect(conflict).toHaveProperty('message', 'You are already in a group');
    groups.create.mockRejectedValueOnce(knownError('P1001'));
    await expect(repository.createGroup({ name: 'Team', admin: person })).rejects.toBeInstanceOf(
      DatabaseUnavailableError,
    );
    const bug = new TypeError('bug');
    groups.create.mockRejectedValueOnce(bug);
    await expect(repository.createGroup({ name: 'Team', admin: person })).rejects.toBe(bug);
  });

  it('deletes a group (memberships and invitations cascade in the database)', async () => {
    const { group: groups, repository } = setup();
    groups.deleteMany.mockResolvedValue({ count: 1 });
    await repository.deleteGroup('group-1');
    expect(groups.deleteMany).toHaveBeenCalledWith({ where: { id: 'group-1' } });
  });

  it('lists members in joining order and removes one', async () => {
    const { membership, repository } = setup();
    membership.findMany.mockResolvedValue([]);
    membership.deleteMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });

    await repository.listMembers('group-1');
    expect(membership.findMany).toHaveBeenCalledWith({
      where: { groupId: 'group-1' },
      select: { userId: true, email: true, joinedAt: true },
      orderBy: [{ joinedAt: 'asc' }, { userId: 'asc' }],
    });
    await expect(repository.removeMember('group-1', 'user-1')).resolves.toBe(true);
    await expect(repository.removeMember('group-1', 'user-1')).resolves.toBe(false);
    expect(membership.deleteMany).toHaveBeenCalledWith({
      where: { groupId: 'group-1', userId: 'user-1' },
    });
  });

  it('checks member addresses and counts members plus invitations', async () => {
    const { membership, invitation, repository } = setup();
    membership.count.mockResolvedValueOnce(1).mockResolvedValueOnce(3);
    invitation.count.mockResolvedValue(2);

    await expect(repository.hasMemberWithEmail('group-1', 'a@example.test')).resolves.toBe(true);
    expect(membership.count).toHaveBeenCalledWith({
      where: { groupId: 'group-1', email: 'a@example.test' },
    });
    await expect(repository.countSeats('group-1')).resolves.toBe(5);
  });

  it('creates, lists and deletes invitations of a group', async () => {
    const { invitation, repository } = setup();
    const row = { id: 'inv-1', email: 'b@example.test', createdAt };
    invitation.create.mockResolvedValue(row);
    invitation.findMany.mockResolvedValue([row]);
    invitation.deleteMany.mockResolvedValue({ count: 1 });
    const newInvitation = {
      groupId: 'group-1',
      email: 'b@example.test',
      invitedByEmail: 'a@example.test',
    };

    await expect(repository.createInvitation(newInvitation)).resolves.toBe(row);
    expect(invitation.create).toHaveBeenCalledWith({
      data: newInvitation,
      select: { id: true, email: true, createdAt: true },
    });
    await expect(repository.listInvitations('group-1')).resolves.toEqual([row]);
    await expect(repository.deleteInvitation('group-1', 'inv-1')).resolves.toBe(true);
    expect(invitation.deleteMany).toHaveBeenCalledWith({
      where: { id: 'inv-1', groupId: 'group-1' },
    });
  });

  it('reports a second invitation to the same address as ConflictError', async () => {
    const { invitation, repository } = setup();
    invitation.create.mockRejectedValue(knownError('P2002'));
    await expect(
      repository.createInvitation({ groupId: 'g', email: 'b@example.test', invitedByEmail: 'a' }),
    ).rejects.toThrow('This email address is already invited');
  });

  it('lists received invitations newest first with the group name', async () => {
    const { invitation, repository } = setup();
    invitation.findMany.mockResolvedValue([
      {
        id: 'inv-1',
        groupId: 'group-1',
        invitedByEmail: 'a@example.test',
        createdAt,
        group: { name: 'Team' },
      },
    ]);

    await expect(repository.listReceivedInvitations('b@example.test', 50)).resolves.toEqual([
      {
        id: 'inv-1',
        groupId: 'group-1',
        groupName: 'Team',
        invitedByEmail: 'a@example.test',
        createdAt,
      },
    ]);
    expect(invitation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: 'b@example.test' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 50,
      }),
    );
  });

  describe('acceptInvitation', () => {
    it('deletes the invitation and adds the membership in one transaction', async () => {
      const { invitation, membership, repository } = setup();
      invitation.findFirst.mockResolvedValue({ groupId: 'group-1', group });
      invitation.deleteMany.mockResolvedValue({ count: 1 });
      membership.create.mockResolvedValue({});

      await expect(repository.acceptInvitation('inv-1', person)).resolves.toBe(group);
      expect(invitation.findFirst).toHaveBeenCalledWith({
        where: { id: 'inv-1', email: person.email },
        select: { groupId: true, group: { select: groupSelect } },
      });
      expect(membership.create).toHaveBeenCalledWith({
        data: { userId: person.id, groupId: 'group-1', email: person.email },
      });
    });

    it('resolves null when no such invitation is addressed to the person', async () => {
      const { invitation, membership, repository } = setup();
      invitation.findFirst.mockResolvedValue(null);
      await expect(repository.acceptInvitation('inv-1', person)).resolves.toBeNull();
      expect(membership.create).not.toHaveBeenCalled();
    });

    it('resolves null when the invitation went away meanwhile', async () => {
      const { invitation, membership, repository } = setup();
      invitation.findFirst.mockResolvedValue({ groupId: 'group-1', group });
      invitation.deleteMany.mockResolvedValue({ count: 0 });
      await expect(repository.acceptInvitation('inv-1', person)).resolves.toBeNull();
      expect(membership.create).not.toHaveBeenCalled();
    });

    it('reports joining a second group as ConflictError', async () => {
      const { invitation, membership, repository } = setup();
      invitation.findFirst.mockResolvedValue({ groupId: 'group-1', group });
      invitation.deleteMany.mockResolvedValue({ count: 1 });
      membership.create.mockRejectedValue(knownError('P2002'));
      await expect(repository.acceptInvitation('inv-1', person)).rejects.toBeInstanceOf(
        ConflictError,
      );
    });
  });

  it('declines only an invitation addressed to the address', async () => {
    const { invitation, repository } = setup();
    invitation.deleteMany.mockResolvedValue({ count: 0 });
    await expect(repository.deleteReceivedInvitation('b@example.test', 'inv-1')).resolves.toBe(
      false,
    );
    expect(invitation.deleteMany).toHaveBeenCalledWith({
      where: { id: 'inv-1', email: 'b@example.test' },
    });
  });
});
