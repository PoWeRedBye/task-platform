import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength } from 'class-validator';

/** Body of POST /groups/:groupId/invitations. The address is trimmed and lower-cased. */
export class CreateInvitationRequestDto {
  @ApiProperty({
    description: 'Email address of the person to invite (compared case-insensitively).',
    format: 'email',
    maxLength: 254,
    example: 'colleague@example.com',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'Email must be a valid email address' })
  @MaxLength(254, { message: 'Email must be at most 254 characters' })
  @IsString({ message: 'Email must be a string' })
  email: string;
}
