import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

/**
 * Route parameters of /tasks/:id. Ids are UUIDs (version 7, time-ordered); validating the format
 * at the boundary turns malformed ids into 400 instead of a database error.
 */
export class TaskIdRequestDto {
  @ApiProperty({
    description: 'Task id (UUID).',
    example: '0194b26e-0a6a-72cb-8c87-2127ed902000',
    format: 'uuid',
  })
  @IsUUID('all', { message: 'Task id must be a UUID' })
  id: string;
}
