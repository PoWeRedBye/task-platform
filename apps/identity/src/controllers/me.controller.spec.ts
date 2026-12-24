import { jest } from '@jest/globals';
import { Test } from '@nestjs/testing';

import type { Caller, Group } from '../interfaces/index.js';
import { GroupsService, InvitationsService } from '../services/index.js';
import { MeController } from './me.controller.js';

const caller: Caller = { id: 'user-1', accessToken: 'token' };
const createdAt = new Date('2026-12-01T10:00:00.000Z');
const group: Group = { id: 'g1', name: 'Team', adminId: 'admin-1', createdAt };

describe('MeController', () => {
  async function setup() {
    const groups = { profile: jest.fn<GroupsService['profile']>() };
    const invitations = {
      received: jest.fn<InvitationsService['received']>(),
      accept: jest.fn<InvitationsService['accept']>(),
      decline: jest.fn<InvitationsService['decline']>(),
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [MeController],
      providers: [
        { provide: GroupsService, useValue: groups },
        { provide: InvitationsService, useValue: invitations },
      ],
    }).compile();
    return { groups, invitations, controller: moduleRef.get(MeController) };
  }

  it('returns the profile with the group as the caller sees it', async () => {
    const { groups, controller } = await setup();
    groups.profile.mockResolvedValue({ id: caller.id, email: 'a@example.test', group });

    await expect(controller.profile(caller)).resolves.toEqual({
      id: caller.id,
      email: 'a@example.test',
      group: { id: 'g1', name: 'Team', isAdmin: false, createdAt: '2026-12-01T10:00:00.000Z' },
    });
    expect(groups.profile).toHaveBeenCalledWith(caller);
  });

  it('lists received invitations as DTOs', async () => {
    const { invitations, controller } = await setup();
    invitations.received.mockResolvedValue([
      { id: 'i1', groupId: 'g1', groupName: 'Team', invitedByEmail: 'b@example.test', createdAt },
    ]);

    await expect(controller.receivedInvitations(caller)).resolves.toEqual([
      {
        id: 'i1',
        groupId: 'g1',
        groupName: 'Team',
        invitedByEmail: 'b@example.test',
        createdAt: '2026-12-01T10:00:00.000Z',
      },
    ]);
  });

  it('accepts and declines invitations by id', async () => {
    const { invitations, controller } = await setup();
    invitations.accept.mockResolvedValue(group);
    invitations.decline.mockResolvedValue(undefined);

    await expect(controller.accept(caller, { invitationId: 'i1' })).resolves.toMatchObject({
      id: 'g1',
      isAdmin: false,
    });
    expect(invitations.accept).toHaveBeenCalledWith(caller, 'i1');
    await controller.decline(caller, { invitationId: 'i2' });
    expect(invitations.decline).toHaveBeenCalledWith(caller, 'i2');
  });
});
