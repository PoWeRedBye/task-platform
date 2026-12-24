import { jest } from '@jest/globals';

import { ConflictError, ForbiddenError, NotFoundError } from '@task-platform/nest-common';

import type { Caller, Group, Invitation } from '../interfaces/index.js';
import type { GroupsRepository } from '../repository/index.js';
import type { GroupsService } from './groups.service.js';
import { InvitationsService } from './invitations.service.js';

const admin: Caller = { id: 'admin-1', accessToken: 'token-admin' };
const invitee: Caller = { id: 'invitee-1', accessToken: 'token-invitee' };
const group: Group = {
  id: 'group-1',
  name: 'Team',
  adminId: admin.id,
  createdAt: new Date('2026-12-01T00:00:00Z'),
};
const invitation: Invitation = {
  id: 'invitation-1',
  email: 'invitee@example.test',
  createdAt: new Date('2026-12-02T00:00:00Z'),
};

function setup() {
  const repository = {
    findGroupOf: jest.fn<GroupsRepository['findGroupOf']>().mockResolvedValue(null),
    hasMemberWithEmail: jest.fn<GroupsRepository['hasMemberWithEmail']>().mockResolvedValue(false),
    countSeats: jest.fn<GroupsRepository['countSeats']>().mockResolvedValue(1),
    createInvitation: jest.fn<GroupsRepository['createInvitation']>().mockResolvedValue(invitation),
    listInvitations: jest.fn<GroupsRepository['listInvitations']>().mockResolvedValue([invitation]),
    deleteInvitation: jest.fn<GroupsRepository['deleteInvitation']>().mockResolvedValue(true),
    listReceivedInvitations: jest
      .fn<GroupsRepository['listReceivedInvitations']>()
      .mockResolvedValue([]),
    acceptInvitation: jest.fn<GroupsRepository['acceptInvitation']>().mockResolvedValue(group),
    deleteReceivedInvitation: jest
      .fn<GroupsRepository['deleteReceivedInvitation']>()
      .mockResolvedValue(true),
  };
  const groups = {
    requireAdmin: jest.fn<GroupsService['requireAdmin']>().mockResolvedValue(group),
    person: jest.fn<GroupsService['person']>((caller) =>
      Promise.resolve({ id: caller.id, email: `${caller.id}@example.test` }),
    ),
  };
  const service = new InvitationsService(
    repository as unknown as GroupsRepository,
    groups as unknown as GroupsService,
  );
  return { repository, groups, service };
}

describe('InvitationsService', () => {
  describe('invite', () => {
    it('creates the invitation with the admin’s address', async () => {
      const { service, repository, groups } = setup();
      await expect(service.invite(admin, group.id, 'invitee@example.test')).resolves.toBe(
        invitation,
      );
      expect(groups.requireAdmin).toHaveBeenCalledWith(admin.id, group.id);
      expect(repository.createInvitation).toHaveBeenCalledWith({
        groupId: group.id,
        email: 'invitee@example.test',
        invitedByEmail: 'admin-1@example.test',
      });
    });

    it('needs the admin', async () => {
      const { service, groups, repository } = setup();
      groups.requireAdmin.mockRejectedValue(new ForbiddenError('Only the group admin can do this'));
      await expect(service.invite(invitee, group.id, 'x@example.test')).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      expect(repository.createInvitation).not.toHaveBeenCalled();
    });

    it('refuses an address that is already a member', async () => {
      const { service, repository } = setup();
      repository.hasMemberWithEmail.mockResolvedValue(true);
      await expect(service.invite(admin, group.id, 'admin-1@example.test')).rejects.toThrow(
        'This person is already a member',
      );
    });

    it('refuses when members and invitations reach 50', async () => {
      const { service, repository } = setup();
      repository.countSeats.mockResolvedValue(50);
      await expect(service.invite(admin, group.id, 'x@example.test')).rejects.toBeInstanceOf(
        ConflictError,
      );
      expect(repository.createInvitation).not.toHaveBeenCalled();
    });
  });

  it('lists and revokes invitations as the admin', async () => {
    const { service, repository } = setup();
    await expect(service.list(admin.id, group.id)).resolves.toEqual([invitation]);
    await service.revoke(admin.id, group.id, invitation.id);
    expect(repository.deleteInvitation).toHaveBeenCalledWith(group.id, invitation.id);
    repository.deleteInvitation.mockResolvedValue(false);
    await expect(service.revoke(admin.id, group.id, invitation.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('lists the invitations addressed to the caller, at most 50', async () => {
    const { service, repository } = setup();
    await service.received(invitee);
    expect(repository.listReceivedInvitations).toHaveBeenCalledWith('invitee-1@example.test', 50);
  });

  describe('accept', () => {
    it('joins the group of the invitation', async () => {
      const { service, repository } = setup();
      await expect(service.accept(invitee, invitation.id)).resolves.toBe(group);
      expect(repository.acceptInvitation).toHaveBeenCalledWith(invitation.id, {
        id: invitee.id,
        email: 'invitee-1@example.test',
      });
    });

    it('refuses while the caller is in a group', async () => {
      const { service, repository } = setup();
      repository.findGroupOf.mockResolvedValue(group);
      await expect(service.accept(invitee, invitation.id)).rejects.toBeInstanceOf(ConflictError);
      expect(repository.acceptInvitation).not.toHaveBeenCalled();
    });

    it('is 404 when no such invitation is addressed to the caller', async () => {
      const { service, repository } = setup();
      repository.acceptInvitation.mockResolvedValue(null);
      await expect(service.accept(invitee, invitation.id)).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it('declines an invitation addressed to the caller', async () => {
    const { service, repository } = setup();
    await service.decline(invitee, invitation.id);
    expect(repository.deleteReceivedInvitation).toHaveBeenCalledWith(
      'invitee-1@example.test',
      invitation.id,
    );
    repository.deleteReceivedInvitation.mockResolvedValue(false);
    await expect(service.decline(invitee, invitation.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});
