import { Injectable } from '@nestjs/common';

import { ConflictError, NotFoundError } from '@task-platform/nest-common';

import type { Caller, Group, Invitation, ReceivedInvitation } from '../interfaces/index.js';
import { GroupsRepository } from '../repository/index.js';
import { GroupsService } from './groups.service.js';

/** Members and pending invitations together, so lists stay bounded. */
const MAX_GROUP_SEATS = 50;
/** Invitations a user sees at once, newest first. */
const RECEIVED_INVITATIONS_LIMIT = 50;
const INVITATION_NOT_FOUND = 'Invitation not found';

/**
 * Invitations by email address: the group admin invites an address; whoever signs in with that
 * (verified) address sees the invitation and accepts or declines it.
 */
@Injectable()
export class InvitationsService {
  constructor(
    private readonly repository: GroupsRepository,
    private readonly groups: GroupsService,
  ) {}

  async invite(caller: Caller, groupId: string, email: string): Promise<Invitation> {
    await this.groups.requireAdmin(caller.id, groupId);
    if (await this.repository.hasMemberWithEmail(groupId, email)) {
      throw new ConflictError('This person is already a member');
    }
    if ((await this.repository.countSeats(groupId)) >= MAX_GROUP_SEATS) {
      throw new ConflictError(
        `A group has at most ${String(MAX_GROUP_SEATS)} members and invitations`,
      );
    }
    const admin = await this.groups.person(caller);
    return this.repository.createInvitation({ groupId, email, invitedByEmail: admin.email });
  }

  async list(userId: string, groupId: string): Promise<Invitation[]> {
    await this.groups.requireAdmin(userId, groupId);
    return this.repository.listInvitations(groupId);
  }

  async revoke(userId: string, groupId: string, invitationId: string): Promise<void> {
    await this.groups.requireAdmin(userId, groupId);
    if (!(await this.repository.deleteInvitation(groupId, invitationId))) {
      throw new NotFoundError(INVITATION_NOT_FOUND);
    }
  }

  async received(caller: Caller): Promise<ReceivedInvitation[]> {
    const person = await this.groups.person(caller);
    return this.repository.listReceivedInvitations(person.email, RECEIVED_INVITATIONS_LIMIT);
  }

  async accept(caller: Caller, invitationId: string): Promise<Group> {
    if (await this.repository.findGroupOf(caller.id)) {
      throw new ConflictError('Leave your current group before joining another one');
    }
    const group = await this.repository.acceptInvitation(
      invitationId,
      await this.groups.person(caller),
    );
    if (!group) throw new NotFoundError(INVITATION_NOT_FOUND);
    return group;
  }

  async decline(caller: Caller, invitationId: string): Promise<void> {
    const person = await this.groups.person(caller);
    if (!(await this.repository.deleteReceivedInvitation(person.email, invitationId))) {
      throw new NotFoundError(INVITATION_NOT_FOUND);
    }
  }
}
