import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { TaskIdRequestDto } from './task-id.request.dto.js';

function messages(id: unknown): string[] {
  return validateSync(plainToInstance(TaskIdRequestDto, { id })).flatMap((error) =>
    Object.values(error.constraints ?? {}),
  );
}

describe('TaskIdRequestDto', () => {
  it('accepts a MongoDB ObjectId', () => {
    expect(messages('6b26e0a6a2cbc872127ed902')).toEqual([]);
  });

  it.each(['abc', '6b26e0a6a2cbc872127ed90z', '6b26e0a6a2cbc872127ed9021', ''])(
    'rejects %j',
    (id) => {
      expect(messages(id)).toEqual(['Task id must be a 24-character hexadecimal ObjectId']);
    },
  );
});
