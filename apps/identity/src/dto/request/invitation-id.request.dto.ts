import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

/** Route parameters of /me/invitations/:invitationId. */
export class InvitationIdRequestDto {
  @ApiProperty({ description: 'Invitation id (UUID).', format: 'uuid' })
  @IsUUID('all', { message: 'Invitation id must be a UUID' })
  invitationId: string;
}
