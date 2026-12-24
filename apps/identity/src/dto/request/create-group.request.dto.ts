import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

const GROUP_NAME_MAX_LENGTH = 100;

/** Body of POST /groups. The name is trimmed before validation. */
export class CreateGroupRequestDto {
  @ApiProperty({
    description: 'Group name. Leading and trailing whitespace is removed before validation.',
    minLength: 1,
    maxLength: GROUP_NAME_MAX_LENGTH,
    example: 'Platform team',
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  // Decorators run bottom-up: type first, then emptiness, then length; only the first failure is reported.
  @MaxLength(GROUP_NAME_MAX_LENGTH, {
    message: `Name must be at most ${String(GROUP_NAME_MAX_LENGTH)} characters`,
  })
  @IsNotEmpty({ message: 'Name must not be empty' })
  @IsString({ message: 'Name must be a string' })
  name: string;
}
