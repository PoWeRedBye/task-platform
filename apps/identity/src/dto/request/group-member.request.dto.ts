import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

import { GroupIdRequestDto } from './group-id.request.dto.js';

/** Route parameters of /groups/:groupId/members/:userId. */
export class GroupMemberRequestDto extends GroupIdRequestDto {
  @ApiProperty({ description: 'User id of the member (Cognito `sub`, a UUID).', format: 'uuid' })
  @IsUUID('all', { message: 'User id must be a UUID' })
  userId: string;
}
