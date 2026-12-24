import { Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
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
import { InvitationIdRequestDto } from '../dto/request/index.js';
import {
  GroupResponseDto,
  ProfileResponseDto,
  ReceivedInvitationResponseDto,
} from '../dto/response/index.js';
import type { Caller } from '../interfaces/index.js';
import { GroupsService, InvitationsService } from '../services/index.js';

/** The signed-in user: their profile and the invitations addressed to them. */
@ApiTags('me')
@ApiBearerAuth()
@ApiUnauthorizedResponse({
  description: 'Missing, invalid or expired access token',
  type: ApiErrorResponseDto,
})
@ApiForbiddenResponse({
  description: 'The account has no verified email address',
  type: ApiErrorResponseDto,
})
@ApiServiceUnavailableResponse({
  description: 'Database or user pool unavailable',
  type: ApiErrorResponseDto,
})
@Controller('me')
export class MeController {
  constructor(
    private readonly groups: GroupsService,
    private readonly invitations: InvitationsService,
  ) {}

  @Get()
  @ApiOperation({ operationId: 'getProfile', summary: 'The signed-in user and their group' })
  @ApiOkResponse({ type: ProfileResponseDto })
  async profile(@CurrentCaller() caller: Caller): Promise<ProfileResponseDto> {
    return ProfileResponseDto.fromDomain(await this.groups.profile(caller));
  }

  @Get('invitations')
  @ApiOperation({
    operationId: 'listReceivedInvitations',
    summary: 'Pending invitations addressed to my email address, newest first (at most 50)',
  })
  @ApiOkResponse({ type: [ReceivedInvitationResponseDto] })
  async receivedInvitations(
    @CurrentCaller() caller: Caller,
  ): Promise<ReceivedInvitationResponseDto[]> {
    const invitations = await this.invitations.received(caller);
    return invitations.map((invitation) => ReceivedInvitationResponseDto.fromDomain(invitation));
  }

  @Post('invitations/:invitationId/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'acceptInvitation', summary: 'Join the group of an invitation' })
  @ApiOkResponse({ type: GroupResponseDto, description: 'The group joined' })
  @ApiBadRequestResponse({ description: 'Malformed id', type: ApiErrorResponseDto })
  @ApiNotFoundResponse({
    description: 'No such invitation addressed to me',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({ description: 'Already in a group', type: ApiErrorResponseDto })
  async accept(
    @CurrentCaller() caller: Caller,
    @Param() { invitationId }: InvitationIdRequestDto,
  ): Promise<GroupResponseDto> {
    const group = await this.invitations.accept(caller, invitationId);
    return GroupResponseDto.fromDomain(group, caller.id);
  }

  @Delete('invitations/:invitationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'declineInvitation', summary: 'Decline an invitation' })
  @ApiNoContentResponse({ description: 'Declined' })
  @ApiBadRequestResponse({ description: 'Malformed id', type: ApiErrorResponseDto })
  @ApiNotFoundResponse({
    description: 'No such invitation addressed to me',
    type: ApiErrorResponseDto,
  })
  async decline(
    @CurrentCaller() caller: Caller,
    @Param() { invitationId }: InvitationIdRequestDto,
  ): Promise<void> {
    await this.invitations.decline(caller, invitationId);
  }
}
