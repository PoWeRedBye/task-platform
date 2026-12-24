import { Injectable } from '@nestjs/common';

import { ConflictError, ForbiddenError, NotFoundError } from '@task-platform/nest-common';

import type { Caller, Group, GroupMembers, Person, Profile } from '../interfaces/index.js';
import { GroupsRepository } from '../repository/index.js';
import { UserDirectory } from './user-directory.js';

const GROUP_NOT_FOUND = 'Group not found';

/**
 * Groups and their members. A user is in at most one group; the creator is the group's admin.
 * Someone else's group behaves exactly like a missing one (404), so group ids cannot be probed.
 */
@Injectable()
export class GroupsService {
  constructor(
    private readonly repository: GroupsRepository,
    private readonly users: UserDirectory,
  ) {}

  async profile(caller: Caller): Promise<Profile> {
    const [person, group] = await Promise.all([
      this.person(caller),
      this.repository.findGroupOf(caller.id),
    ]);
    return { ...person, group };
  }

  async create(caller: Caller, name: string): Promise<Group> {
    if (await this.repository.findGroupOf(caller.id)) {
      throw new ConflictError('You are already in a group');
    }
    return this.repository.createGroup({ name, admin: await this.person(caller) });
  }

  async members(userId: string, groupId: string): Promise<GroupMembers> {
    const group = await this.requireMembership(userId, groupId);
    return { group, members: await this.repository.listMembers(groupId) };
  }

  /** The admin removes a member, or a member who is not the admin leaves. */
  async removeMember(userId: string, groupId: string, memberId: string): Promise<void> {
    const group = await this.requireMembership(userId, groupId);
    if (memberId !== userId && userId !== group.adminId) {
      throw new ForbiddenError('Only the group admin can remove members');
    }
    if (memberId === group.adminId) {
      throw new ConflictError('The group admin cannot leave the group: delete the group instead');
    }
    if (!(await this.repository.removeMember(groupId, memberId))) {
      throw new NotFoundError('Member not found');
    }
  }

  async delete(userId: string, groupId: string): Promise<void> {
    await this.requireAdmin(userId, groupId);
    await this.repository.deleteGroup(groupId);
  }

  /** The group, if the user is its admin; 404 for non-members, 403 for other members. */
  async requireAdmin(userId: string, groupId: string): Promise<Group> {
    const group = await this.requireMembership(userId, groupId);
    if (group.adminId !== userId) throw new ForbiddenError('Only the group admin can do this');
    return group;
  }

  /** The caller with their email address from the user pool. */
  async person(caller: Caller): Promise<Person> {
    return { id: caller.id, email: await this.users.verifiedEmail(caller.accessToken) };
  }

  private async requireMembership(userId: string, groupId: string): Promise<Group> {
    const group = await this.repository.findGroupOf(userId);
    if (group?.id !== groupId) throw new NotFoundError(GROUP_NOT_FOUND);
    return group;
  }
}
