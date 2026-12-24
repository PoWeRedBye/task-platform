import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { CreateInvitationRequestDto } from './create-invitation.request.dto.js';

function validate(email: unknown) {
  const dto = plainToInstance(CreateInvitationRequestDto, { email });
  const messages = validateSync(dto, { stopAtFirstError: true }).flatMap((error) =>
    Object.values(error.constraints ?? {}),
  );
  return { dto, messages };
}

describe('CreateInvitationRequestDto', () => {
  it('trims and lower-cases the address', () => {
    expect(validate('  Colleague@Example.COM ')).toEqual({
      dto: { email: 'colleague@example.com' },
      messages: [],
    });
  });

  it.each([
    ['not a string', 5, 'Email must be a string'],
    ['malformed', 'colleague', 'Email must be a valid email address'],
    ['too long', `${'x'.repeat(250)}@example.com`, 'Email must be at most 254 characters'],
  ])('rejects a %s address', (_label, email, message) => {
    expect(validate(email).messages).toEqual([message]);
  });
});
