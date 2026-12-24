import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

import { GroupIdRequestDto } from './group-id.request.dto.js';

/** Route parameters of /groups/:groupId/invitations/:invitationId. */
export class GroupInvitationRequestDto extends GroupIdRequestDto {
  @ApiProperty({ description: 'Invitation id (UUID).', format: 'uuid' })
  @IsUUID('all', { message: 'Invitation id must be a UUID' })
  invitationId: string;
}
