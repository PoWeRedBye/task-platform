import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { CreateTaskRequestDto, TASK_TITLE_MAX_LENGTH } from './create-task.request.dto.js';

function check(body: object) {
  const dto = plainToInstance(CreateTaskRequestDto, body);
  const messages = validateSync(dto, { stopAtFirstError: true }).flatMap((error) =>
    Object.values(error.constraints ?? {}),
  );
  return { dto, messages };
}

describe('CreateTaskRequestDto', () => {
  it('trims the title', () => {
    const { dto, messages } = check({ title: '  Buy milk  ' });
    expect(messages).toEqual([]);
    expect(dto.title).toBe('Buy milk');
  });

  it.each([
    ['missing', {}, 'Title must be a string'],
    ['not a string', { title: 42 }, 'Title must be a string'],
    ['empty', { title: '' }, 'Title must not be empty'],
    ['whitespace only', { title: '   ' }, 'Title must not be empty'],
    [
      'too long',
      { title: 'x'.repeat(TASK_TITLE_MAX_LENGTH + 1) },
      `Title must be at most ${TASK_TITLE_MAX_LENGTH} characters`,
    ],
  ])('rejects a title that is %s with one message', (_case, body, message) => {
    expect(check(body).messages).toEqual([message]);
  });

  it('accepts a title of exactly the maximum length', () => {
    expect(check({ title: 'x'.repeat(TASK_TITLE_MAX_LENGTH) }).messages).toEqual([]);
  });
});
