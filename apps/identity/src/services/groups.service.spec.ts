import { jest } from '@jest/globals';

import { ConflictError, ForbiddenError, NotFoundError } from '@task-platform/nest-common';

import type { Caller, Group } from '../interfaces/index.js';
import type { GroupsRepository } from '../repository/index.js';
import { GroupsService } from './groups.service.js';
import type { UserDirectory } from './user-directory.js';

const admin: Caller = { id: 'admin-1', accessToken: 'token-admin' };
const member: Caller = { id: 'member-1', accessToken: 'token-member' };
const group: Group = {
  id: 'group-1',
  name: 'Team',
  adminId: admin.id,
  createdAt: new Date('2026-12-01T00:00:00Z'),
};

function setup(groupOf: Group | null = group) {
  const repository = {
    findGroupOf: jest.fn<GroupsRepository['findGroupOf']>().mockResolvedValue(groupOf),
    createGroup: jest.fn<GroupsRepository['createGroup']>().mockResolvedValue(group),
    deleteGroup: jest.fn<GroupsRepository['deleteGroup']>().mockResolvedValue(undefined),
    listMembers: jest.fn<GroupsRepository['listMembers']>().mockResolvedValue([]),
    removeMember: jest.fn<GroupsRepository['removeMember']>().mockResolvedValue(true),
  };
  const users = {
    verifiedEmail: jest.fn<UserDirectory['verifiedEmail']>().mockResolvedValue('me@example.test'),
  };
  const service = new GroupsService(repository as unknown as GroupsRepository, users);
  return { repository, users, service };
}

describe('GroupsService', () => {
  it('builds the profile from the user pool address and the group', async () => {
    const { service, users } = setup();
    await expect(service.profile(admin)).resolves.toEqual({
      id: admin.id,
      email: 'me@example.test',
      group,
    });
    expect(users.verifiedEmail).toHaveBeenCalledWith('token-admin');
  });

  it('creates a group with the caller as admin when they are in none', async () => {
    const { service, repository } = setup(null);
    await expect(service.create(admin, 'Team')).resolves.toBe(group);
    expect(repository.createGroup).toHaveBeenCalledWith({
      name: 'Team',
      admin: { id: admin.id, email: 'me@example.test' },
    });
  });

  it('refuses to create a second group', async () => {
    const { service, repository } = setup();
    await expect(service.create(admin, 'Team')).rejects.toBeInstanceOf(ConflictError);
    expect(repository.createGroup).not.toHaveBeenCalled();
  });

  it('lists members of the caller’s own group only', async () => {
    const { service, repository } = setup();
    await expect(service.members(member.id, group.id)).resolves.toEqual({ group, members: [] });
    await expect(service.members(member.id, 'other-group')).rejects.toBeInstanceOf(NotFoundError);
    expect(repository.listMembers).toHaveBeenCalledTimes(1);
  });

  it('treats a caller without a group like a missing group', async () => {
    const { service } = setup(null);
    await expect(service.members(member.id, group.id)).rejects.toThrow('Group not found');
  });

  describe('removeMember', () => {
    it('lets a member leave', async () => {
      const { service, repository } = setup();
      await service.removeMember(member.id, group.id, member.id);
      expect(repository.removeMember).toHaveBeenCalledWith(group.id, member.id);
    });

    it('lets the admin remove a member', async () => {
      const { service, repository } = setup();
      await service.removeMember(admin.id, group.id, member.id);
      expect(repository.removeMember).toHaveBeenCalledWith(group.id, member.id);
    });

    it('forbids members to remove others, the admin included', async () => {
      const { service } = setup();
      await expect(service.removeMember(member.id, group.id, 'member-2')).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      await expect(service.removeMember(member.id, group.id, admin.id)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });

    it('does not let the admin leave', async () => {
      const { service, repository } = setup();
      await expect(service.removeMember(admin.id, group.id, admin.id)).rejects.toBeInstanceOf(
        ConflictError,
      );
      expect(repository.removeMember).not.toHaveBeenCalled();
    });

    it('reports a missing member as 404', async () => {
      const { service, repository } = setup();
      repository.removeMember.mockResolvedValue(false);
      await expect(service.removeMember(admin.id, group.id, 'gone')).rejects.toThrow(
        'Member not found',
      );
    });
  });

  it('deletes the group for the admin only', async () => {
    const { service, repository } = setup();
    await expect(service.delete(member.id, group.id)).rejects.toBeInstanceOf(ForbiddenError);
    await service.delete(admin.id, group.id);
    expect(repository.deleteGroup).toHaveBeenCalledWith(group.id);
  });
});
