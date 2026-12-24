import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { CreateGroupRequestDto } from './create-group.request.dto.js';

function validate(name: unknown) {
  const dto = plainToInstance(CreateGroupRequestDto, { name });
  const messages = validateSync(dto, { stopAtFirstError: true }).flatMap((error) =>
    Object.values(error.constraints ?? {}),
  );
  return { dto, messages };
}

describe('CreateGroupRequestDto', () => {
  it('trims the name', () => {
    expect(validate('  Platform team  ')).toEqual({
      dto: { name: 'Platform team' },
      messages: [],
    });
  });

  it.each([
    ['empty', '', 'Name must not be empty'],
    ['whitespace only', '   ', 'Name must not be empty'],
    ['not a string', 5, 'Name must be a string'],
    ['too long', 'x'.repeat(101), 'Name must be at most 100 characters'],
  ])('rejects a %s name', (_label, name, message) => {
    expect(validate(name).messages).toEqual([message]);
  });
});
