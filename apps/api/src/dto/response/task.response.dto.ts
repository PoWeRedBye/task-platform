import { ApiProperty } from '@nestjs/swagger';

import type { Task } from '../../interfaces/task.interface.js';

/** Task as returned by the API. Dates are ISO 8601 strings on the wire. */
export class TaskResponseDto {
  @ApiProperty({ example: '6b26e0a6a2cbc872127ed902' })
  id: string;

  @ApiProperty({ example: 'Implement authentication' })
  title: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-19T19:53:09.712Z' })
  createdAt: string;

  static fromDomain(task: Task): TaskResponseDto {
    return { id: task.id, title: task.title, createdAt: task.createdAt.toISOString() };
  }
}
