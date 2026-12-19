import { ApiProperty } from '@nestjs/swagger';
import { IsMongoId } from 'class-validator';

/**
 * Route parameters of /tasks/:id. Ids are MongoDB ObjectIds; validating the format at the
 * boundary turns malformed ids into 400 instead of a database error.
 */
export class TaskIdRequestDto {
  @ApiProperty({
    description: 'Task id (MongoDB ObjectId, 24 hexadecimal characters).',
    example: '6b26e0a6a2cbc872127ed902',
    pattern: '^[0-9a-fA-F]{24}$',
  })
  @IsMongoId({ message: 'Task id must be a 24-character hexadecimal ObjectId' })
  id: string;
}
