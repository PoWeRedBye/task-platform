import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { ApiErrorResponseDto } from '@task-platform/nest-common';

import { CurrentCaller } from '../common/decorators/index.js';
import {
  CreateGroupRequestDto,
  CreateInvitationRequestDto,
  GroupIdRequestDto,
  GroupInvitationRequestDto,
  GroupMemberRequestDto,
} from '../dto/request/index.js';
import {
  GroupResponseDto,
  InvitationResponseDto,
  MemberResponseDto,
} from '../dto/response/index.js';
import type { Caller } from '../interfaces/index.js';
import { GroupsService, InvitationsService } from '../services/index.js';

/**
 * Groups, members and invitations. Only members see a group (others get 404); only the admin
 * invites, removes members and deletes the group (other members get 403).
 */
@ApiTags('groups')
@ApiBearerAuth()
@ApiUnauthorizedResponse({
  description: 'Missing, invalid or expired access token',
  type: ApiErrorResponseDto,
})
@ApiServiceUnavailableResponse({
  description: 'Database or user pool unavailable',
  type: ApiErrorResponseDto,
})
@Controller('groups')
export class GroupsController {
  constructor(
    private readonly groups: GroupsService,
    private readonly invitations: InvitationsService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ operationId: 'createGroup', summary: 'Create a group; I become its admin' })
  @ApiCreatedResponse({ type: GroupResponseDto })
  @ApiBadRequestResponse({ description: 'Validation failed', type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ description: 'No verified email address', type: ApiErrorResponseDto })
  @ApiConflictResponse({ description: 'Already in a group', type: ApiErrorResponseDto })
  async create(
    @CurrentCaller() caller: Caller,
    @Body() { name }: CreateGroupRequestDto,
  ): Promise<GroupResponseDto> {
    return GroupResponseDto.fromDomain(await this.groups.create(caller, name), caller.id);
  }

  @Delete(':groupId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'deleteGroup', summary: 'Delete my group (admin only)' })
  @ApiNoContentResponse({ description: 'Deleted with its memberships and invitations' })
  @ApiBadRequestResponse({ description: 'Malformed id', type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ description: 'Not the group admin', type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ description: 'Not my group', type: ApiErrorResponseDto })
  async remove(
    @CurrentCaller() caller: Caller,
    @Param() { groupId }: GroupIdRequestDto,
  ): Promise<void> {
    await this.groups.delete(caller.id, groupId);
  }

  @Get(':groupId/members')
  @ApiOperation({ operationId: 'listMembers', summary: 'Members of my group, in joining order' })
  @ApiOkResponse({ type: [MemberResponseDto] })
  @ApiBadRequestResponse({ description: 'Malformed id', type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ description: 'Not my group', type: ApiErrorResponseDto })
  async members(
    @CurrentCaller() caller: Caller,
    @Param() { groupId }: GroupIdRequestDto,
  ): Promise<MemberResponseDto[]> {
    const { group, members } = await this.groups.members(caller.id, groupId);
    return members.map((member) => MemberResponseDto.fromDomain(member, group.adminId));
  }

  @Delete(':groupId/members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'removeMember',
    summary: 'Remove a member (admin), or leave the group (my own user id, not the admin)',
  })
  @ApiNoContentResponse({ description: 'Removed' })
  @ApiBadRequestResponse({ description: 'Malformed id', type: ApiErrorResponseDto })
  @ApiForbiddenResponse({
    description: 'Removing someone else without being the admin',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Not my group, or no such member',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: 'The admin cannot leave; delete the group instead',
    type: ApiErrorResponseDto,
  })
  async removeMember(
    @CurrentCaller() caller: Caller,
    @Param() { groupId, userId }: GroupMemberRequestDto,
  ): Promise<void> {
    await this.groups.removeMember(caller.id, groupId, userId);
  }

  @Post(':groupId/invitations')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    operationId: 'createInvitation',
    summary: 'Invite an email address (admin only)',
  })
  @ApiCreatedResponse({ type: InvitationResponseDto })
  @ApiBadRequestResponse({ description: 'Validation failed', type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ description: 'Not the group admin', type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ description: 'Not my group', type: ApiErrorResponseDto })
  @ApiConflictResponse({
    description: 'Already a member, already invited, or the group is full (50)',
    type: ApiErrorResponseDto,
  })
  async invite(
    @CurrentCaller() caller: Caller,
    @Param() { groupId }: GroupIdRequestDto,
    @Body() { email }: CreateInvitationRequestDto,
  ): Promise<InvitationResponseDto> {
    return InvitationResponseDto.fromDomain(await this.invitations.invite(caller, groupId, email));
  }

  @Get(':groupId/invitations')
  @ApiOperation({ operationId: 'listInvitations', summary: 'Pending invitations (admin only)' })
  @ApiOkResponse({ type: [InvitationResponseDto] })
  @ApiBadRequestResponse({ description: 'Malformed id', type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ description: 'Not the group admin', type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ description: 'Not my group', type: ApiErrorResponseDto })
  async invitationList(
    @CurrentCaller() caller: Caller,
    @Param() { groupId }: GroupIdRequestDto,
  ): Promise<InvitationResponseDto[]> {
    const invitations = await this.invitations.list(caller.id, groupId);
    return invitations.map((invitation) => InvitationResponseDto.fromDomain(invitation));
  }

  @Delete(':groupId/invitations/:invitationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'revokeInvitation', summary: 'Revoke an invitation (admin only)' })
  @ApiNoContentResponse({ description: 'Revoked' })
  @ApiBadRequestResponse({ description: 'Malformed id', type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ description: 'Not the group admin', type: ApiErrorResponseDto })
  @ApiNotFoundResponse({
    description: 'Not my group, or no such invitation',
    type: ApiErrorResponseDto,
  })
  async revoke(
    @CurrentCaller() caller: Caller,
    @Param() { groupId, invitationId }: GroupInvitationRequestDto,
  ): Promise<void> {
    await this.invitations.revoke(caller.id, groupId, invitationId);
  }
}
