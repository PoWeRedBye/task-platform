import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min, ValidateBy } from 'class-validator';

import { decodeTaskCursor } from '../../common/pagination/index.js';
import type { TaskPageQuery } from '../../interfaces/index.js';

const TASK_PAGE_SIZE_DEFAULT = 20;
const TASK_PAGE_SIZE_MAX = 100;

/** Query of GET /tasks: one page of the caller's tasks, newest first. */
export class ListTasksRequestDto {
  @ApiPropertyOptional({
    description: 'Page size.',
    minimum: 1,
    maximum: TASK_PAGE_SIZE_MAX,
    default: TASK_PAGE_SIZE_DEFAULT,
  })
  @IsOptional()
  @Max(TASK_PAGE_SIZE_MAX, {
    message: `limit must not be greater than ${String(TASK_PAGE_SIZE_MAX)}`,
  })
  @Min(1, { message: 'limit must be at least 1' })
  @IsInt({ message: 'limit must be a whole number' })
  @Type(() => Number)
  limit?: number;

  @ApiPropertyOptional({
    description: 'The `X-Next-Cursor` header of the previous page. Omit it for the first page.',
  })
  @IsOptional()
  @ValidateBy({
    name: 'isTaskCursor',
    validator: {
      validate: (value: unknown) => typeof value === 'string' && decodeTaskCursor(value) !== null,
      defaultMessage: () => 'cursor is not a page cursor issued by this API',
    },
  })
  @IsString({ message: 'cursor must be a string' })
  cursor?: string;

  /** The validated query as a domain page request. */
  toQuery(): TaskPageQuery {
    return {
      limit: this.limit ?? TASK_PAGE_SIZE_DEFAULT,
      after: this.cursor === undefined ? null : decodeTaskCursor(this.cursor),
    };
  }
}
