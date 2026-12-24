import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

/** Route parameters of /groups/:groupId. Malformed ids are a 400, not a database error. */
export class GroupIdRequestDto {
  @ApiProperty({ description: 'Group id (UUID).', format: 'uuid' })
  @IsUUID('all', { message: 'Group id must be a UUID' })
  groupId: string;
}
