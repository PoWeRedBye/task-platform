import { ApiProperty } from '@nestjs/swagger';

import type { Profile } from '../../interfaces/index.js';
import { GroupResponseDto } from './group.response.dto.js';

/** The signed-in user and their group. */
export class ProfileResponseDto {
  @ApiProperty({ description: 'User id (Cognito `sub`).', format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'email', example: 'me@example.com' })
  email: string;

  @ApiProperty({
    type: GroupResponseDto,
    nullable: true,
    description: 'The group the user is in; null when they are in none.',
  })
  group: GroupResponseDto | null;

  static fromDomain(profile: Profile): ProfileResponseDto {
    return {
      id: profile.id,
      email: profile.email,
      group: profile.group ? GroupResponseDto.fromDomain(profile.group, profile.id) : null,
    };
  }
}
