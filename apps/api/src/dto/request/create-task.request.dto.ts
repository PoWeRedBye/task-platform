import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export const TASK_TITLE_MAX_LENGTH = 200;

/** Body of POST /tasks. The title is trimmed before validation, so whitespace-only titles are rejected. */
export class CreateTaskRequestDto {
  @ApiProperty({
    description: 'Task title. Leading and trailing whitespace is removed before validation.',
    minLength: 1,
    maxLength: TASK_TITLE_MAX_LENGTH,
    example: 'Implement authentication',
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  // Decorators run bottom-up: type first, then emptiness, then length; only the first failure is reported.
  @MaxLength(TASK_TITLE_MAX_LENGTH, {
    message: `Title must be at most ${TASK_TITLE_MAX_LENGTH} characters`,
  })
  @IsNotEmpty({ message: 'Title must not be empty' })
  @IsString({ message: 'Title must be a string' })
  title: string;
}
