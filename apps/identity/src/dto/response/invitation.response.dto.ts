import { ApiProperty } from '@nestjs/swagger';

import type { Invitation } from '../../interfaces/index.js';

/** A pending invitation as the group admin sees it. */
export class InvitationResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'email', example: 'colleague@example.com' })
  email: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-23T19:53:09.712Z' })
  createdAt: string;

  static fromDomain(invitation: Invitation): InvitationResponseDto {
    return {
      id: invitation.id,
      email: invitation.email,
      createdAt: invitation.createdAt.toISOString(),
    };
  }
}
