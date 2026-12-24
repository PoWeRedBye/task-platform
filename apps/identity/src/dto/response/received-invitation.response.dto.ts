import { ApiProperty } from '@nestjs/swagger';

import type { ReceivedInvitation } from '../../interfaces/index.js';

/** A pending invitation addressed to the signed-in user. */
export class ReceivedInvitationResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'uuid' })
  groupId: string;

  @ApiProperty({ example: 'Platform team' })
  groupName: string;

  @ApiProperty({ format: 'email', example: 'admin@example.com' })
  invitedByEmail: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-23T19:53:09.712Z' })
  createdAt: string;

  static fromDomain(invitation: ReceivedInvitation): ReceivedInvitationResponseDto {
    return {
      id: invitation.id,
      groupId: invitation.groupId,
      groupName: invitation.groupName,
      invitedByEmail: invitation.invitedByEmail,
      createdAt: invitation.createdAt.toISOString(),
    };
  }
}
