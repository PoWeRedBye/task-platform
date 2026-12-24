import { jest } from '@jest/globals';
import { Test } from '@nestjs/testing';

import type { Caller, Group } from '../interfaces/index.js';
import { GroupsService, InvitationsService } from '../services/index.js';
import { GroupsController } from './groups.controller.js';

const caller: Caller = { id: 'admin-1', accessToken: 'token' };
const createdAt = new Date('2026-12-01T10:00:00.000Z');
const iso = '2026-12-01T10:00:00.000Z';
const group: Group = { id: 'g1', name: 'Team', adminId: 'admin-1', createdAt };

describe('GroupsController', () => {
  async function setup() {
    const groups = {
      create: jest.fn<GroupsService['create']>(),
      delete: jest.fn<GroupsService['delete']>(),
      members: jest.fn<GroupsService['members']>(),
      removeMember: jest.fn<GroupsService['removeMember']>(),
    };
    const invitations = {
      invite: jest.fn<InvitationsService['invite']>(),
      list: jest.fn<InvitationsService['list']>(),
      revoke: jest.fn<InvitationsService['revoke']>(),
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [GroupsController],
      providers: [
        { provide: GroupsService, useValue: groups },
        { provide: InvitationsService, useValue: invitations },
      ],
    }).compile();
    return { groups, invitations, controller: moduleRef.get(GroupsController) };
  }

  it('creates a group and returns it as the admin sees it', async () => {
    const { groups, controller } = await setup();
    groups.create.mockResolvedValue(group);

    await expect(controller.create(caller, { name: 'Team' })).resolves.toEqual({
      id: 'g1',
      name: 'Team',
      isAdmin: true,
      createdAt: iso,
    });
    expect(groups.create).toHaveBeenCalledWith(caller, 'Team');
  });

  it('lists members with the admin flag', async () => {
    const { groups, controller } = await setup();
    groups.members.mockResolvedValue({
      group,
      members: [
        { userId: 'admin-1', email: 'a@example.test', joinedAt: createdAt },
        { userId: 'user-2', email: 'b@example.test', joinedAt: createdAt },
      ],
    });

    await expect(controller.members(caller, { groupId: 'g1' })).resolves.toEqual([
      { userId: 'admin-1', email: 'a@example.test', isAdmin: true, joinedAt: iso },
      { userId: 'user-2', email: 'b@example.test', isAdmin: false, joinedAt: iso },
    ]);
    expect(groups.members).toHaveBeenCalledWith('admin-1', 'g1');
  });

  it('passes ids through for deleting the group and removing a member', async () => {
    const { groups, controller } = await setup();
    await controller.remove(caller, { groupId: 'g1' });
    await controller.removeMember(caller, { groupId: 'g1', userId: 'user-2' });
    expect(groups.delete).toHaveBeenCalledWith('admin-1', 'g1');
    expect(groups.removeMember).toHaveBeenCalledWith('admin-1', 'g1', 'user-2');
  });

  it('invites, lists and revokes invitations', async () => {
    const { invitations, controller } = await setup();
    const invitation = { id: 'i1', email: 'b@example.test', createdAt };
    invitations.invite.mockResolvedValue(invitation);
    invitations.list.mockResolvedValue([invitation]);

    const expected = { id: 'i1', email: 'b@example.test', createdAt: iso };
    await expect(
      controller.invite(caller, { groupId: 'g1' }, { email: 'b@example.test' }),
    ).resolves.toEqual(expected);
    expect(invitations.invite).toHaveBeenCalledWith(caller, 'g1', 'b@example.test');
    await expect(controller.invitationList(caller, { groupId: 'g1' })).resolves.toEqual([expected]);
    await controller.revoke(caller, { groupId: 'g1', invitationId: 'i1' });
    expect(invitations.revoke).toHaveBeenCalledWith('admin-1', 'g1', 'i1');
  });
});
