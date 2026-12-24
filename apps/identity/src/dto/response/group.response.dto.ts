import { ApiProperty } from '@nestjs/swagger';

import type { Group } from '../../interfaces/index.js';

/** A group as the signed-in user sees it. */
export class GroupResponseDto {
  @ApiProperty({ format: 'uuid', example: '0194b26e-0a6a-72cb-8c87-2127ed902000' })
  id: string;

  @ApiProperty({ example: 'Platform team' })
  name: string;

  @ApiProperty({ description: 'Whether the signed-in user is the group admin.' })
  isAdmin: boolean;

  @ApiProperty({ format: 'date-time', example: '2026-12-23T19:53:09.712Z' })
  createdAt: string;

  static fromDomain(group: Group, userId: string): GroupResponseDto {
    return {
      id: group.id,
      name: group.name,
      isAdmin: group.adminId === userId,
      createdAt: group.createdAt.toISOString(),
    };
  }
}
