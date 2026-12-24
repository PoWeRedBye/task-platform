import { ApiProperty } from '@nestjs/swagger';

import type { Member } from '../../interfaces/index.js';

export class MemberResponseDto {
  @ApiProperty({ description: 'User id (Cognito `sub`).', format: 'uuid' })
  userId: string;

  @ApiProperty({ format: 'email', example: 'colleague@example.com' })
  email: string;

  @ApiProperty({ description: 'Whether this member is the group admin.' })
  isAdmin: boolean;

  @ApiProperty({ format: 'date-time', example: '2026-12-23T19:53:09.712Z' })
  joinedAt: string;

  static fromDomain(member: Member, adminId: string): MemberResponseDto {
    return {
      userId: member.userId,
      email: member.email,
      isAdmin: member.userId === adminId,
      joinedAt: member.joinedAt.toISOString(),
    };
  }
}
